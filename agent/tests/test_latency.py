"""Speed: milestone timings, router skip, voice right after the drawing, warm connections."""

from __future__ import annotations

import asyncio
import json
import time

from tests.conftest import FIXTURES, offline_container
from tests.test_live_pipeline import ATTENTION_SPEC, ROUTE_FLOW, SCRIPT, _replies, _request, _run
from tujie_agent.adapters.models import FakeModelClient
from tujie_agent.adapters.voice import FakeTts
from tujie_agent.config import Settings
from tujie_agent.container import Adapters, build_container
from tujie_agent.contracts import DoneEvent, Region, RoutedEvent, Source
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import ModelUnavailableError
from tujie_agent.pipeline.steps.route import obvious_kind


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
