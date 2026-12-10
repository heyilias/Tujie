"""`features.narration_in_fill`: the filler writes the narration right after the spec, in the same
reply. The spec is handed on as soon as its part is complete; the narration streams on into the
script, and there is no separate narrator call."""

from __future__ import annotations

import asyncio
import json
from typing import Any

from tests.conftest import FIXTURES, offline_container, read_json
from tujie_agent.adapters.voice.fake import FakeTts
from tujie_agent.config import Settings
from tujie_agent.container import Adapters, Container
from tujie_agent.contracts import ExplainRequest, ScriptEvent, SpecFinalEvent
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus, EventRecorder
from tujie_agent.pipeline.inline_narration import InlineNarration, split_reply
from tujie_agent.pipeline.spec_json import parse_spec

SPEC = read_json(FIXTURES / "specs" / "flow_attention.json")
TEXT = read_json(FIXTURES / "sources" / "attention_paragraph.json")["text"]
NARRATION = {
    "lesson": {"hook": "Each word pulls in what it needs.", "analogy": "Like a librarian."},
    "segments": [
        {
            "element_id": f"e{i}",
            "say": f"Beat {i} explains why.",
            "note": f"note {i}",
            "motion": {"action": "focus", "targets": [f"e{i}"]},
        }
        for i in range(1, 5)
    ],
}
MERGED = json.dumps({**SPEC, "narration": NARRATION}, ensure_ascii=False)


def _no_hook(settings: Settings) -> Settings:
    """The fast path without the hook step (its call would take the first scripted reply)."""
    profiles = {
        n: [s for s in steps if s != "hook"] for n, steps in settings.pipeline.profiles.items()
    }
    return settings.model_copy(
        update={"pipeline": settings.pipeline.model_copy(update={"profiles": profiles})}
    )


async def _run(container: Container) -> tuple[list[Any], RequestContext]:
    bus, recorder = EventBus(), EventRecorder()
    bus.subscribe(recorder)
    ctx = RequestContext(
        request_id="inline",
        request=ExplainRequest(screen_rect=[0, 0, 800, 200], clipboard_text=TEXT),
    )
    await container.orchestrator.run(ctx, bus)
    return recorder.events, ctx


def test_split_reply_closes_the_spec_part() -> None:
    assert split_reply('{"title":"x","body":{"steps":[]}') is None
    spec, narration = split_reply('```json\n{"title":"x","body":{"a":1},"narration":{"lesson":')  # type: ignore[misc]
    assert json.loads(spec[spec.index("{") :]) == {"title": "x", "body": {"a": 1}}
    assert narration == '{"lesson":'


def test_the_spec_parses_without_the_narration() -> None:
    spec, problems = parse_spec(MERGED, "flow", "en")
    assert problems == [] and spec is not None and spec.title == SPEC["title"]


async def test_one_call_writes_the_drawing_and_the_narration(fast_settings: Settings) -> None:
    settings = _no_hook(fast_settings)
    assert settings.features.narration_in_fill  # on in config.yaml
    claude = settings.roles["filler"][0].model
    container, clients = offline_container(
        settings, {claude: [MERGED]}, adapters=Adapters(tts=FakeTts())
    )
    events, ctx = await _run(container)

    system, _ = clients[claude].calls[0]
    assert "# The narration, in the same reply" in system.content
    assert len(clients[claude].calls) == 1  # no narrator call
    final = next(e for e in events if isinstance(e, SpecFinalEvent))
    assert [e.id for e in final.spec.elements] == ["e1", "e2", "e3", "e4"]
    last = [e for e in events if isinstance(e, ScriptEvent)][-1]
    assert [s.say for s in last.segments] == [f"Beat {i} explains why." for i in range(1, 5)]
    assert [s.motion.action for s in last.segments if s.motion] == ["focus"] * 4
    assert last.lesson is not None and last.lesson.hook == "Each word pulls in what it needs."
    assert any("narration streams in the filler's reply" in n for n in ctx.notes)


async def test_without_a_narration_in_the_reply_the_narrator_writes_it(
    fast_settings: Settings,
) -> None:
    settings = _no_hook(fast_settings)
    claude = settings.roles["filler"][0].model
    script = json.dumps(
        {"segments": [{"element_id": "e1", "say": "From the narrator.", "note": "n"}]}
    )
    container, clients = offline_container(
        settings, {claude: [json.dumps(SPEC), script]}, adapters=Adapters(tts=FakeTts())
    )
    events, _ = await _run(container)
    assert len(clients[claude].calls) == 2
    last = [e for e in events if isinstance(e, ScriptEvent)][-1]
    assert last.segments[0].say == "From the narrator."


async def test_the_drawing_does_not_wait_for_the_narration() -> None:
    """The spec is handed on while the narration still streams (a real stream, not a burst)."""
    inline = InlineNarration()
    seen: list[str] = []

    async def on_text(text: str) -> None:
        seen.append(text)

    follower = asyncio.create_task(inline.follow(on_text))
    await inline.update('{"lesson":{"hook":"A"}')
    await asyncio.sleep(0)
    assert not follower.done()
    await inline.update('{"lesson":{"hook":"A"},"segments":[]}')
    inline.finish()
    assert await follower == '{"lesson":{"hook":"A"},"segments":[]}'
    assert seen[-1].endswith("[]}")


async def test_a_failed_reply_after_the_spec_falls_back_to_labels_or_the_narrator() -> None:
    inline = InlineNarration()
    await inline.update('{"lesson":{"hook":"A"},"segm')
    inline.finish(failed=True)
    assert (
        inline.failed
        and await inline.follow(lambda _t: asyncio.sleep(0)) == '{"lesson":{"hook":"A"},"segm'
    )
