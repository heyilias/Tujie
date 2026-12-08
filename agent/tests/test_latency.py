"""Speed: milestone timings, router skip, voice right after the drawing, warm connections."""

from __future__ import annotations

import asyncio
import json
import time
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from tests.conftest import FIXTURES, offline_container
from tests.test_live_pipeline import (
    ATTENTION_SPEC,
    ROUTE_FLOW,
    SCRIPT,
    _replies,
    _request,
    _run,
)
from tujie_agent.adapters.models import FakeModelClient
from tujie_agent.adapters.voice import FakeTts
from tujie_agent.api import create_app
from tujie_agent.config import Settings
from tujie_agent.container import (
    Adapters,
    ProviderConnections,
    build_container,
    real_client_factory,
)
from tujie_agent.contracts import (
    AudioEvent,
    DoneEvent,
    Region,
    RoutedEvent,
    ScriptEvent,
    Source,
)
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import ModelUnavailableError
from tujie_agent.pipeline.events import EventBus, EventRecorder
from tujie_agent.pipeline.steps.narrate import PriorityLimiter
from tujie_agent.pipeline.steps.route import obvious_kind
from tujie_agent.ports.models import Completion, Message


async def test_the_done_event_carries_every_milestone_in_order(live_settings: Settings) -> None:
    replies = _replies(live_settings, router=[ROUTE_FLOW, SCRIPT], filler=[ATTENTION_SPEC])
    container, _ = offline_container(live_settings, replies, Adapters(tts=FakeTts()))
    recorder, _ = await _run(container, _request())
    done = recorder.events[-1]
    assert isinstance(done, DoneEvent) and done.timings is not None
    t = done.timings
    assert None not in (
        t.routed_ms,
        t.first_partial_ms,
        t.spec_final_ms,
        t.first_script_ms,
        t.first_audio_ms,
        t.done_ms,
    )
    assert t.routed_ms <= t.first_partial_ms <= t.spec_final_ms <= t.first_audio_ms  # type: ignore[operator]
    assert t.spec_final_ms <= t.first_script_ms <= t.done_ms == done.total_ms  # type: ignore[operator]


async def test_milestones_not_reached_stay_empty(settings: Settings) -> None:
    # The offline fixture profile: no stream (no spec_partial) and no voice.
    container, _ = offline_container(settings)
    recorder, _ = await _run(container, _request())
    timings = recorder.events[-1].timings  # type: ignore[union-attr]
    assert timings is not None
    assert timings.first_partial_ms is None and timings.first_audio_ms is None
    assert timings.spec_final_ms is not None and timings.first_script_ms is not None


TABLE_TEXT = json.loads((FIXTURES / "sources" / "results_table.json").read_text(encoding="utf-8"))[
    "text"
]
TABLE_SPEC = (FIXTURES / "specs" / "table_results.json").read_text(encoding="utf-8")


def _router_calls(clients: dict[str, FakeModelClient]) -> int:
    return sum(
        1
        for client in clients.values()
        for call in client.calls
        if call[0].content.startswith("# TuJie router")
    )


async def test_a_table_with_no_question_is_routed_without_the_router(
    live_settings: Settings,
) -> None:
    replies = _replies(live_settings, filler=[TABLE_SPEC])
    container, clients = offline_container(live_settings, replies)
    recorder, ctx = await _run(container, _request(TABLE_TEXT))
    assert _router_calls(clients) == 0
    routed = next(e for e in recorder.events if isinstance(e, RoutedEvent))
    assert routed.visual_type == "table"
    assert ctx.route is not None and ctx.route.main_region == "r1"
    assert "no router call: a table region" in " ".join(ctx.notes)
    assert recorder.names.index("routed") < recorder.names.index("spec_final")


async def test_a_question_or_plain_text_still_goes_to_the_router(
    live_settings: Settings,
) -> None:
    route_table = json.dumps({"visual_type": "table", "main_region": "r1"})
    replies = _replies(live_settings, router=[route_table], filler=[TABLE_SPEC])
    container, clients = offline_container(live_settings, replies)
    await _run(container, _request(TABLE_TEXT, question="Which model is best?"))
    assert _router_calls(clients) == 1

    replies = _replies(live_settings, router=[ROUTE_FLOW], filler=[ATTENTION_SPEC])
    container, clients = offline_container(live_settings, replies)
    await _run(container, _request())
    assert _router_calls(clients) == 1


async def test_the_router_skip_can_be_turned_off(live_settings: Settings) -> None:
    off = live_settings.model_copy(
        update={"routing": live_settings.routing.model_copy(update={"skip_router_for": []})}
    )
    route_table = json.dumps({"visual_type": "table", "main_region": "r1"})
    replies = _replies(off, router=[route_table], filler=[TABLE_SPEC])
    container, clients = offline_container(off, replies)
    await _run(container, _request(TABLE_TEXT))
    assert _router_calls(clients) == 1


def _region(rid: str, kind: str, text: str) -> Region:
    return Region.model_validate({"id": rid, "kind": kind, "text": text, "box": [0, 0, 1, 1]})


def test_a_formula_inside_a_paragraph_is_not_obvious() -> None:
    formula = _region("r2", "formula", "E = mc^2")
    alone = Source.model_validate(
        {
            "source_id": "s",
            "origin": "ocr",
            "text": "E = mc^2",
            "regions": [_region("r1", "text", "Equation 3"), formula],
            "screen_rect": [0, 0, 1, 1],
            "document_id": "d",
        }
    )
    ctx = RequestContext(request_id="x", request=_request("E = mc^2"))
    assert obvious_kind(ctx, alone, "r2", {"formula"}) == "formula"
    long_text = "Mass and energy are related. " * 10
    paragraph = alone.model_copy(update={"regions": [_region("r1", "text", long_text), formula]})
    assert obvious_kind(ctx, paragraph, "r2", {"formula"}) is None
    assert obvious_kind(ctx, alone, "r2", {"table"}) is None


class _SlowRouter:
    """Answers the router only after a long wait; streams are unavailable."""

    def __init__(self, model: str) -> None:
        self.model = model

    async def complete(self, messages, *, json_output, timeout_s):  # type: ignore[no-untyped-def]
        await asyncio.sleep(30)
        raise AssertionError("the router budget should have stopped this")

    async def stream(self, messages, *, timeout_s):  # type: ignore[no-untyped-def]
        raise ModelUnavailableError("down")
        yield ""


async def test_a_slow_router_is_cut_off_by_the_routing_budget(live_settings: Settings) -> None:
    quick = live_settings.model_copy(
        update={"routing": live_settings.routing.model_copy(update={"router_budget_s": 0.05})}
    )
    container = build_container(
        quick, client_factory=lambda choice: _SlowRouter(choice.model), adapters=Adapters()
    )
    started = time.perf_counter()
    recorder, ctx = await _run(container, _request())
    assert time.perf_counter() - started < 5
    routed = next(e for e in recorder.events if isinstance(e, RoutedEvent))
    assert routed.visual_type == "text_card"
    assert "over the 0.05 s budget" in " ".join(ctx.notes)


class _Roles:
    """Router, filler and a slow streaming narrator, told apart by their system prompt."""

    def __init__(self, model: str, script: str = SCRIPT, chunk_s: float = 0.01) -> None:
        self.model = model
        self._script = script
        self._chunk_s = chunk_s
        self.narrator_done_at: float | None = None
        self.calls: list[list[Message]] = []

    async def complete(self, messages, *, json_output, timeout_s):  # type: ignore[no-untyped-def]
        self.calls.append(messages)
        return Completion(text=ROUTE_FLOW, model=self.model)

    async def stream(self, messages, *, timeout_s):  # type: ignore[no-untyped-def]
        self.calls.append(messages)
        if not messages[0].content.startswith("# TuJie narration script"):
            yield ATTENTION_SPEC
            return
        for start in range(0, len(self._script), 8):
            await asyncio.sleep(self._chunk_s)
            yield self._script[start : start + 8]
        self.narrator_done_at = time.perf_counter()


def _streaming_container(settings: Settings, tts: FakeTts, **kwargs: Any) -> Any:
    models: dict[str, _Roles] = {}

    def build(choice: Any) -> _Roles:
        return models.setdefault(choice.model, _Roles(choice.model, **kwargs))

    return build_container(settings, client_factory=build, adapters=Adapters(tts=tts)), models


async def test_the_source_words_are_spoken_before_the_narrator_has_finished(
    live_settings: Settings,
) -> None:
    tts = FakeTts()
    container, _ = _streaming_container(live_settings, tts)
    times: list[tuple[str, float]] = []
    bus, recorder = EventBus(), EventRecorder()
    bus.subscribe(recorder)

    async def clock(event: Any) -> None:
        times.append((event.event, time.perf_counter()))

    bus.subscribe(clock)
    ctx = RequestContext(request_id="t", request=_request())
    await container.orchestrator.run(ctx, bus)

    names = [n for n in recorder.names if n != "trace"]
    audio = [e for e in recorder.events if isinstance(e, AudioEvent)]
    # Narration order, exactly what the app's AudioQueue plays in arrival order.
    assert [(e.element_id, e.part) for e in audio] == [
        (f"e{n}", part) for n in range(1, 5) for part in ("read", "say")
    ]
    # The first clip (e1's source words) goes out before the narrator has written e1's say.
    first_audio = names.index("audio")
    first_written = next(
        i
        for i, e in enumerate(e for e in recorder.events if e.event != "trace")
        if isinstance(e, ScriptEvent) and e.segments[0].say
    )
    assert names.index("spec_final") < names.index("script") < first_audio < first_written
    # Every say clip comes after a script event in which that element's say is written.
    seen_written: set[str] = set()
    for event in recorder.events:
        if isinstance(event, ScriptEvent):
            seen_written |= {s.element_id for s in event.segments if s.say}
        if isinstance(event, AudioEvent) and event.part == "say":
            assert event.element_id in seen_written
    assert names[-1] == "done"
    assert ctx.script_feed is not None and ctx.script_feed.complete
    assert [s.say for s in ctx.script] == [f"why step {n} matters" for n in range(1, 5)]


async def test_explanations_are_spoken_as_they_land_not_after_the_whole_script(
    live_settings: Settings,
) -> None:
    tts = FakeTts()
    container, models = _streaming_container(live_settings, tts, chunk_s=0.02)
    bus, stamps = EventBus(), []

    async def clock(event: Any) -> None:
        if isinstance(event, AudioEvent):
            stamps.append((event.element_id, event.part, time.perf_counter()))

    bus.subscribe(clock)
    await container.orchestrator.run(RequestContext(request_id="t", request=_request()), bus)
    narrator = next(m for m in models.values() if m.narrator_done_at is not None)
    e1_say = next(t for eid, part, t in stamps if (eid, part) == ("e1", "say"))
    assert narrator.narrator_done_at is not None and e1_say < narrator.narrator_done_at


async def test_a_narrator_that_fails_mid_way_leaves_labels_and_no_one_waits(
    live_settings: Settings,
) -> None:
    half = SCRIPT[: len(SCRIPT) // 2]  # e1 and e2 written, then the stream just ends
    container, _ = _streaming_container(live_settings, FakeTts(), script=half)
    recorder, _ = await _run(container, _request())
    final = [e for e in recorder.events if isinstance(e, ScriptEvent)][-1]
    assert final.segments[0].say == "why step 1 matters"
    assert final.segments[3].say == final.segments[3].note  # the label
    audio = [e for e in recorder.events if isinstance(e, AudioEvent)]
    assert len(audio) == 8 and recorder.names[-1] == "done"


async def test_the_voice_gives_a_free_place_to_the_clip_that_plays_soonest() -> None:
    limiter = PriorityLimiter(1)
    order: list[int] = []
    gate = asyncio.Event()

    async def hold() -> None:
        async with limiter.slot(0):
            await gate.wait()

    async def clip(priority: int) -> None:
        async with limiter.slot(priority):
            order.append(priority)

    holder = asyncio.create_task(hold())
    await asyncio.sleep(0)
    waiting = [asyncio.create_task(clip(p)) for p in (6, 8, 1, 4)]  # e1's say (1) asks late
    await asyncio.sleep(0)
    gate.set()
    await asyncio.gather(holder, *waiting)
    assert order == [1, 4, 6, 8]


async def test_warming_opens_each_keyed_provider_once_and_never_fails(
    live_settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"data": []})

    monkeypatch.setenv("ZHIPU_API_KEY", "test-key")
    connections = ProviderConnections(live_settings, httpx.MockTransport(handler))
    assert connections.used() == ["zhipu"]  # the glm model set: one provider for every role
    result = await connections.warm()
    assert result["zhipu"].endswith(" ms")
    [request] = seen
    assert request.method == "GET" and request.url.path.endswith("/models")
    assert request.headers["Authorization"] == "Bearer test-key"

    def broken(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("offline")

    offline = ProviderConnections(live_settings, httpx.MockTransport(broken))
    assert (await offline.warm())["zhipu"] == "failed (ConnectError)"
    monkeypatch.setenv("ZHIPU_API_KEY", "")
    assert (await connections.warm())["zhipu"] == "no key"
    assert len(seen) == 1
    await connections.aclose()
    await offline.aclose()


async def test_every_model_of_a_provider_shares_one_http_client(
    live_settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    paths: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        paths.append(request.url.path)
        reply = {"choices": [{"message": {"content": "{}"}}], "usage": {}}
        return httpx.Response(200, json=reply)

    monkeypatch.setenv("ZHIPU_API_KEY", "test-key")
    connections = ProviderConnections(live_settings, httpx.MockTransport(handler))
    build = real_client_factory(live_settings, connections)
    router = build(live_settings.roles["router"][0])
    filler = build(live_settings.roles["filler"][0])
    hello = [Message(role="user", content="hi")]
    await router.complete(hello, json_output=True, timeout_s=1)
    await filler.complete(hello, json_output=True, timeout_s=1)
    assert len(paths) == 2 and all(p.endswith("/chat/completions") for p in paths)
    assert connections.client("zhipu") is connections.client("zhipu")
    await connections.aclose()


async def test_fixed_prompt_parts_come_first_and_are_byte_stable_for_prompt_caching(
    live_settings: Settings,
) -> None:
    """Providers cache a prompt's longest repeated prefix: the system prompt (rules, worked
    examples) must be the first message and identical across requests; what varies comes last."""

    async def prompts(**fields: Any) -> tuple[dict[str, str], list[str]]:
        container, models = _streaming_container(live_settings, FakeTts())
        ctx = RequestContext(request_id="t", request=_request(**fields))
        await container.orchestrator.run(ctx, EventBus())
        calls = [messages for model in models.values() for messages in model.calls]
        for messages in calls:
            assert [m.role for m in messages] == ["system", "user"]
        systems = {m[0].content.splitlines()[0]: m[0].content for m in calls}
        return systems, [m[1].content for m in calls]

    first, first_users = await prompts(language_override="zh")
    second, second_users = await prompts(question="Why softmax?", language_override="en")
    assert len(first) == 3  # router, filler, narrator
    assert first == second
    assert set(first_users).isdisjoint(second_users)  # what varies is only in the last message


def test_the_agent_starts_and_warms_without_any_key(
    live_settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("ZHIPU_API_KEY", "")
    container = build_container(live_settings, adapters=Adapters())
    assert container.connections is not None
    with TestClient(create_app(container, "t")) as client:
        assert client.post("/warm").status_code == 401
        assert client.post("/warm", headers={"X-TuJie-Token": "t"}).status_code == 202
        assert client.get("/health").status_code == 200
