"""The live pipeline (ingest → read_formula → route → cache → fill → check → repair → publish →
narrate → remember) with fake models, fake OCR and fake TTS: no network, no keys."""

from __future__ import annotations

import asyncio
import base64
import json
import time
from typing import Any

from tests.conftest import FIXTURES, Replies, offline_container, role_model, squash
from tujie_agent.adapters.ocr import FakeLayoutDetector, FakeOcrEngine
from tujie_agent.adapters.voice import FakeTts
from tujie_agent.config import Settings
from tujie_agent.container import Adapters, Container
from tujie_agent.contracts import (
    AudioEvent,
    ExplainRequest,
    FollowupRequest,
    RoutedEvent,
    SpecFinalEvent,
    SpecPartialEvent,
    TraceEvent,
)
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus, EventRecorder
from tujie_agent.ports.ocr import LayoutBlock, OcrLine

ATTENTION_SPEC = (FIXTURES / "specs" / "flow_attention.json").read_text(encoding="utf-8")
ATTENTION_TEXT = json.loads(
    (FIXTURES / "sources" / "attention_paragraph.json").read_text(encoding="utf-8")
)["text"]
ROUTE_FLOW = json.dumps({"visual_type": "flow", "main_region": "r1", "level": "standard"})
SCRIPT = json.dumps(
    {
        "segments": [
            {"element_id": f"e{n}", "say": f"why step {n} matters", "note": f"step {n}"}
            for n in range(1, 5)
        ]
    }
)
NARRATION = json.dumps(
    {"segments": [{"element_id": f"e{n}", "text": f"segment {n}"} for n in range(1, 5)]}
)


def _invented_spec() -> str:
    spec = json.loads(ATTENTION_SPEC)
    for element in spec["elements"]:
        element["anchor"] = {"quote": "words that are nowhere in the passage at all"}
    return json.dumps(spec, ensure_ascii=False)


async def _run(
    container: Container, request: ExplainRequest, **ctx_fields: Any
) -> tuple[EventRecorder, RequestContext]:
    bus, recorder = EventBus(), EventRecorder()
    bus.subscribe(recorder)
    ctx = RequestContext(request_id="t1", request=request, **ctx_fields)
    await container.orchestrator.run(ctx, bus)
    return recorder, ctx


def _final(recorder: EventRecorder) -> SpecFinalEvent:
    return next(e for e in recorder.events if isinstance(e, SpecFinalEvent))


def _routed(recorder: EventRecorder) -> RoutedEvent:
    return next(e for e in recorder.events if isinstance(e, RoutedEvent))


def _notes(recorder: EventRecorder) -> str:
    return " | ".join(e.note or "" for e in recorder.events if isinstance(e, TraceEvent))


def _replies(settings: Settings, **by_role: list[str]) -> Replies:
    replies: dict[str, list[str]] = {}
    for role, texts in by_role.items():
        replies.setdefault(role_model(settings, role), []).extend(texts)  # type: ignore[arg-type]
    return replies


def _request(text: str = ATTENTION_TEXT, **fields: Any) -> ExplainRequest:
    return ExplainRequest(screen_rect=[100, 200, 900, 400], clipboard_text=text, **fields)


class _SlowVoice(FakeTts):
    """A voice that takes `delay_s` a clip, and notes each text and the events out when asked."""

    def __init__(self, recorder: EventRecorder, delay_s: float) -> None:
        super().__init__()
        self.recorder, self.delay_s, self.asked_at = recorder, delay_s, []  # type: ignore[var-annotated]

    async def synthesize(self, text: str, language: Any) -> Any:
        self.asked_at.append((text, list(self.recorder.names)))
        await asyncio.sleep(self.delay_s)
        return await super().synthesize(text, language)


async def test_the_first_clip_is_spoken_while_the_filler_writes(live_settings: Settings) -> None:
    bus, recorder = EventBus(), EventRecorder()
    bus.subscribe(recorder)
    voice = _SlowVoice(recorder, delay_s=0.3)
    replies = _replies(live_settings, router=[ROUTE_FLOW, SCRIPT], filler=[ATTENTION_SPEC])
    container, _ = offline_container(live_settings, replies, Adapters(tts=voice))
    ctx = RequestContext(request_id="early", request=_request())
    await container.orchestrator.run(ctx, bus)
    first_audio = next(e for e in recorder.events if isinstance(e, AudioEvent))
    assert (first_audio.element_id, first_audio.part) == ("e1", "read")
    # Its clip was asked for before the drawing was final, and not asked for again after.
    text, events_out = voice.asked_at[0]
    assert text == "dot product of the query with each key" and "spec_final" not in events_out
    assert len(voice.calls) == 8 and not ctx.early_clips


async def test_a_selection_is_routed_filled_streamed_checked_narrated_and_remembered(
    live_settings: Settings,
) -> None:
    tts = FakeTts()
    # Router and script writer share one small model; the second run is the cache-hit repeat.
    # With a script, narration needs no model call of its own.
    small = [ROUTE_FLOW, SCRIPT, ROUTE_FLOW, SCRIPT]
    replies = _replies(live_settings, router=small, filler=[ATTENTION_SPEC])
    container, clients = offline_container(live_settings, replies, Adapters(tts=tts))

    recorder, ctx = await _run(container, _request(document_hint="paper.pdf"))

    names = [n for n in recorder.names if n != "trace"]
    assert names[0] == "routed"
    assert "spec_partial" in names
    assert names.index("spec_final") > max(i for i, n in enumerate(names) if n == "spec_partial")
    assert names[-1] == "done"
    partials = [e for e in recorder.events if isinstance(e, SpecPartialEvent)]
    assert len(partials[0].spec["elements"]) < len(partials[-1].spec["elements"])

    final = _final(recorder)
    assert final.spec.type == "flow"
    assert final.source is not None
    assert all(result.ok for result in final.grounding)

    audio = [e for e in recorder.events if isinstance(e, AudioEvent)]
    # Each element: its source words read aloud, then the script's explanation.
    assert [(e.element_id, e.part) for e in audio[:2]] == [("e1", "read"), ("e1", "say")]
    assert [e.element_id for e in audio] == ["e1", "e1", "e2", "e2", "e3", "e3", "e4", "e4"]
    clip = container.audio.get(audio[0].url.rsplit("/", 1)[1])
    assert clip is not None and clip[1] == "audio/wav"
    # The first two elements' source words are spoken while the filler is still writing.
    assert tts.calls[:2] == [
        ("dot product of the query with each key", "en"),
        ("scaling the result by the square root of the key dimension", "en"),
    ]
    assert ("why step 1 matters", "en") in tts.calls  # no question: English
    assert len(tts.calls) == 8  # each clip once: the early ones are used, not spoken again
    narrate_note = next(e.note for e in recorder.events if getattr(e, "step", "") == "narrate")
    assert "voice: voice x8" in (narrate_note or "")

    traces = {e.step: e for e in recorder.events if isinstance(e, TraceEvent)}
    assert traces["fill"].model == role_model(live_settings, "filler")
    assert (traces["fill"].cost_cny or 0) > 0
    assert recorder.events[-1].total_cost_cny > 0  # type: ignore[union-attr]

    assert final.spec.glossary
    assert container.glossary.list(final.source.document_id) == final.spec.glossary

    # The same selection again costs no filler call (the expensive one): the cache answers.
    again, _ = await _run(
        container,
        _request(document_hint="paper.pdf"),
    )
    assert _final(again).spec == final.spec
    assert len(clients[role_model(live_settings, "filler")].calls) == 1
    assert "cache hit" in _notes(again)
    assert ctx.cost_cny > 0


async def test_filler_prompt_carries_the_rules_examples_and_numbered_source(
    live_settings: Settings,
) -> None:
    replies = _replies(live_settings, router=[ROUTE_FLOW], filler=[ATTENTION_SPEC])
    container, clients = offline_container(live_settings, replies)
    await _run(container, _request())
    system, user = clients[role_model(live_settings, "filler")].calls[0]
    assert 'kind: "added"' in system.content and "Visual: flow" in system.content
    assert "Worked example 1" in system.content
    payload = json.loads(user.content)
    assert payload["visual_type"] == "flow" and payload["source"]["text"] == ATTENTION_TEXT


async def test_an_ungrounded_spec_gets_one_repair_call(live_settings: Settings) -> None:
    replies = _replies(
        live_settings, router=[ROUTE_FLOW], filler=[_invented_spec(), ATTENTION_SPEC]
    )
    container, clients = offline_container(live_settings, replies)
    recorder, _ = await _run(container, _request())
    final = _final(recorder)
    assert final.spec.type == "flow" and all(r.ok for r in final.grounding)
    calls = clients[role_model(live_settings, "filler")].calls
    assert len(calls) == 2
    assert "anchors fail" in calls[1][-1].content
    assert "repaired" in _notes(recorder)


async def test_one_ungrounded_step_of_four_is_dropped_not_repaired(
    live_settings: Settings,
) -> None:
    spec = json.loads(ATTENTION_SPEC)
    spec["elements"][1]["anchor"] = {"quote": "words that are nowhere in the passage at all"}
    replies = _replies(live_settings, router=[ROUTE_FLOW], filler=[json.dumps(spec)])
    container, clients = offline_container(live_settings, replies)
    recorder, _ = await _run(container, _request())
    final = _final(recorder)
    assert [e.id for e in final.spec.elements] == ["e1", "e3", "e4"]
    assert final.spec.body["steps"] == ["e1", "e3", "e4"]
    edges = [(e["source"], e["target"]) for e in final.spec.body["edges"]]
    assert sorted(edges) == [("e1", "e3"), ("e3", "e4")]  # bridged over the dropped step
    assert all(r.ok for r in final.grounding)
    assert len(clients[role_model(live_settings, "filler")].calls) == 1  # no repair call
    assert "dropped 1 ungrounded elements (e2), no repair call" in _notes(recorder)


async def test_invalid_json_is_repaired_with_the_parser_error(live_settings: Settings) -> None:
    replies = _replies(live_settings, router=[ROUTE_FLOW], filler=["{not json", ATTENTION_SPEC])
    container, clients = offline_container(live_settings, replies)
    recorder, _ = await _run(container, _request())
    assert _final(recorder).spec.type == "flow"
    assert "invalid JSON" in clients[role_model(live_settings, "filler")].calls[1][-1].content


async def test_a_second_repair_call_fixes_what_the_first_got_wrong(
    live_settings: Settings,
) -> None:
    replies = _replies(
        live_settings,
        router=[ROUTE_FLOW],
        filler=[_invented_spec(), "{still not json", ATTENTION_SPEC],
    )
    container, clients = offline_container(live_settings, replies)
    recorder, _ = await _run(container, _request())
    assert _final(recorder).spec.type == "flow"
    calls = clients[role_model(live_settings, "filler")].calls
    assert len(calls) == 3
    assert "invalid JSON" in calls[2][-1].content  # told what the first repair got wrong
    assert "repair 1 still had problems" in _notes(recorder)


async def test_a_failed_repair_falls_back_to_a_grounded_text_card(live_settings: Settings) -> None:
    replies = _replies(
        live_settings,
        router=[ROUTE_FLOW],
        filler=[_invented_spec(), _invented_spec(), _invented_spec()],
    )
    container, _ = offline_container(live_settings, replies)
    recorder, ctx = await _run(container, _request())
    assert squash(recorder.names)[-3:] == ["spec_final", "script", "done"]
    final = _final(recorder)
    assert final.spec.type == "text_card"
    assert all(r.ok for r in final.grounding)
    assert ctx.fallback_used == "text_card"
    assert "repair failed (ungrounded)" in _notes(recorder)


async def test_with_every_model_down_the_text_is_still_shown_as_key_points(
    live_settings: Settings,
) -> None:
    container, _ = offline_container(live_settings, {})
    recorder, _ = await _run(container, _request())
    assert squash(recorder.names) == ["routed", "spec_final", "script", "done"]
    assert _final(recorder).spec.type == "text_card"
    notes = _notes(recorder)
    assert "router unavailable" in notes and "fill failed (model_unavailable)" in notes


async def test_narration_failure_never_takes_the_drawing_away(live_settings: Settings) -> None:
    replies = _replies(live_settings, router=[ROUTE_FLOW, SCRIPT], filler=[ATTENTION_SPEC])
    container, _ = offline_container(live_settings, replies, Adapters(tts=FakeTts(fail=True)))
    recorder, _ = await _run(container, _request())
    assert squash(recorder.names, drop=("trace", "spec_partial")) == [
        "routed",
        "spec_final",
        "script",
        "done",
    ]
    assert "TTS failed for 8 of 8 segments" in _notes(recorder)


async def test_router_choice_outside_the_region_kind_uses_the_kinds_default(
    live_settings: Settings,
) -> None:
    table = (FIXTURES / "sources" / "results_table.json").read_text(encoding="utf-8")
    table_text = json.loads(table)["text"]
    table_spec = (FIXTURES / "specs" / "table_results.json").read_text(encoding="utf-8")
    replies = _replies(
        live_settings,
        router=[json.dumps({"visual_type": "flow", "main_region": "r1"})],
        filler=[table_spec],
    )
    container, _ = offline_container(live_settings, replies)
    recorder, _ = await _run(container, _request(table_text))
    final = _final(recorder)
    assert final.spec.type == "table"
    assert all(r.ok for r in final.grounding)


async def test_language_follows_the_question_and_the_manual_switch(
    live_settings: Settings,
) -> None:
    replies = _replies(live_settings, router=[ROUTE_FLOW], filler=[ATTENTION_SPEC])
    container, _ = offline_container(live_settings, replies)
    recorder, _ = await _run(container, _request(question="Why is softmax used here?"))
    assert _routed(recorder).language == "en"

    replies = _replies(live_settings, router=[ROUTE_FLOW], filler=[ATTENTION_SPEC])
    container, _ = offline_container(live_settings, replies)
    recorder, _ = await _run(
        container, _request(question="Why is softmax used here?", language_override="zh")
    )
    assert _routed(recorder).language == "zh"


async def test_example_followup_keeps_the_type_and_sends_the_previous_spec(
    live_settings: Settings, attention_source: Any
) -> None:
    from tujie_agent.contracts import Spec

    previous = Spec.model_validate_json(ATTENTION_SPEC)
    replies = _replies(live_settings, filler=[ATTENTION_SPEC])  # no router call is expected
    container, clients = offline_container(live_settings, replies)
    recorder, _ = await _run(
        container,
        _request(),
        followup=FollowupRequest(request_id="t0", kind="example"),
        previous_spec=previous,
    )
    assert _final(recorder).spec.type == "flow"
    payload = json.loads(clients[role_model(live_settings, "filler")].calls[0][-1].content)
    assert payload["previous_spec"]["title"] == previous.title
    assert "kind 'added'" in payload["instruction"]


async def test_ocr_ingest_reads_text_table_and_formula_regions(live_settings: Settings) -> None:
    lines = [
        OcrLine("Results on the test set.", (10, 10, 300, 30)),
        OcrLine("Model", (10, 60, 80, 80)),
        OcrLine("Accuracy", (200, 60, 300, 80)),
        OcrLine("BERT", (10, 90, 70, 110)),
        OcrLine("91.2", (200, 90, 250, 110)),
        OcrLine("E=mc2", (10, 150, 120, 180)),
    ]
    blocks = [
        LayoutBlock("text", (0, 0, 400, 40)),
        LayoutBlock("table", (0, 50, 400, 120)),
        LayoutBlock("formula", (0, 140, 400, 190)),
        LayoutBlock("figure", (0, 200, 400, 300)),
    ]
    vision = role_model(live_settings, "vision")
    adapters = Adapters(ocr=FakeOcrEngine(lines), layout=FakeLayoutDetector(blocks))
    container, clients = offline_container(live_settings, {vision: ["$$E = mc^2$$"]}, adapters)
    request = ExplainRequest(
        screen_rect=[1000, 500, 1400, 800], crop_png_base64=base64.b64encode(b"png").decode()
    )
    _recorder, ctx = await _run(container, request)

    assert ctx.source is not None
    source = ctx.source
    assert source.origin == "ocr"
    assert [r.kind for r in source.regions] == ["text", "table", "formula", "figure"]
    table = source.regions[1]
    assert table.cells is not None
    assert [[c.text for c in row] for row in table.cells] == [
        ["Model", "Accuracy"],
        ["BERT", "91.2"],
    ]
    assert table.cells[1][1].box == [1200, 590, 1250, 610]  # moved to screen pixels
    assert source.regions[2].latex == "E = mc^2"
    assert "E = mc^2" in source.text
    assert source.regions[3].supported is True  # figures are kept, to be explained
    sent = clients[vision].calls[0][-1]
    assert sent.image_png_base64 == base64.b64encode(b"crop:0,140,400,190").decode()
    assert ctx.crops == {}  # images are dropped once read


async def test_a_tight_paragraph_the_layout_model_calls_a_figure_is_read_as_text(
    live_settings: Settings,
) -> None:
    lines = [
        OcrLine("Photosynthesis happens in two stages. In the light reactions,", (5, 5, 900, 35)),
        OcrLine("chlorophyll absorbs light and splits water, releasing oxygen.", (5, 45, 900, 75)),
    ]
    adapters = Adapters(
        ocr=FakeOcrEngine(lines),
        layout=FakeLayoutDetector([LayoutBlock("figure", (0, 0, 960, 117))]),
    )
    container, _ = offline_container(live_settings, {}, adapters)
    request = ExplainRequest(
        screen_rect=[0, 0, 960, 117], crop_png_base64=base64.b64encode(b"png").decode()
    )
    _recorder, ctx = await _run(container, request)
    assert ctx.source is not None
    assert [r.kind for r in ctx.source.regions] == ["text"]
    assert "chlorophyll absorbs light" in ctx.source.text


async def test_a_chart_with_short_labels_stays_a_figure(live_settings: Settings) -> None:
    lines = [OcrLine("Accuracy", (10, 10, 90, 30)), OcrLine("Epoch", (300, 280, 360, 300))]
    adapters = Adapters(
        ocr=FakeOcrEngine(lines),
        layout=FakeLayoutDetector([LayoutBlock("figure", (0, 0, 400, 300))]),
    )
    container, _ = offline_container(live_settings, {}, adapters)
    request = ExplainRequest(
        screen_rect=[0, 0, 400, 300], crop_png_base64=base64.b64encode(b"png").decode()
    )
    recorder, ctx = await _run(container, request)
    assert ctx.source is not None
    [figure] = ctx.source.regions
    assert (figure.kind, figure.supported, figure.text) == ("figure", True, "Accuracy Epoch")
    # The router is down here: a figure gets the figure visual by default.
    assert _routed(recorder).visual_type == "figure"


async def test_a_chart_is_explained_on_the_figure_without_a_router(
    claude_settings: Settings,
) -> None:
    assert claude_settings.features.filler_chooses_type
    lines = [OcrLine("Accuracy", (10, 10, 90, 30)), OcrLine("Epoch", (300, 280, 360, 300))]
    adapters = Adapters(ocr=FakeOcrEngine(lines))  # no layout model: sparse labels = a figure
    claude = role_model(claude_settings, "filler")
    figure_spec = (FIXTURES / "specs" / "figure_loss_curve.json").read_text(encoding="utf-8")
    container, clients = offline_container(
        claude_settings, {claude: [figure_spec, SCRIPT]}, adapters
    )
    request = ExplainRequest(
        screen_rect=[0, 0, 400, 300], crop_png_base64=base64.b64encode(b"png").decode()
    )
    recorder, ctx = await _run(container, request)
    assert ctx.source is not None and [r.kind for r in ctx.source.regions] == ["figure"]
    system, user = clients[claude].calls[0]
    # Never the plain text card as a choice: the figure tour, with no router call.
    assert "Choosing the visual type yourself" not in system.content
    assert json.loads(user.content.rsplit("\n\n", 1)[-1])["visual_type"] == "figure"
    assert "no router call: a figure is explained on the figure" in ctx.notes
    assert _routed(recorder).visual_type == "figure"


async def test_without_ocr_an_image_only_selection_says_so(live_settings: Settings) -> None:
    container, _ = offline_container(live_settings, {})
    request = ExplainRequest(
        screen_rect=[0, 0, 9, 9], crop_png_base64=base64.b64encode(b"x").decode()
    )
    recorder, _ = await _run(container, request)
    last = recorder.events[-1]
    assert last.event == "error" and last.code == "ocr_empty"


async def test_no_repair_call_once_the_request_is_past_its_repair_budget(
    live_settings: Settings,
) -> None:
    replies = _replies(
        live_settings, router=[ROUTE_FLOW], filler=[_invented_spec(), ATTENTION_SPEC]
    )
    container, clients = offline_container(live_settings, replies)
    late = time.perf_counter() - live_settings.limits.repair_budget_s - 5
    recorder, ctx = await _run(container, _request(), started_at=late)
    assert len(clients[role_model(live_settings, "filler")].calls) == 1
    assert _final(recorder).spec.type == "text_card"
    assert ctx.fallback_used == "text_card"
    assert "no repair after" in _notes(recorder)


async def test_early_clips_start_on_each_element_written_in_full() -> None:
    """The last element of a partial may be half written until the filler moves on to the
    body; at most EARLY_READS clips start early."""
    from types import SimpleNamespace

    from tujie_agent.contracts import SpecPartialEvent
    from tujie_agent.pipeline.context import RequestContext
    from tujie_agent.pipeline.steps.narrate import EARLY_READS, NarrateStep

    tts = FakeTts()
    step = NarrateStep(None, None, tts, None, 0.0)  # type: ignore[arg-type]
    ctx = RequestContext(request_id="r", request=_request())
    ctx.source = SimpleNamespace(text="softmax of the logits; the outputs are positive")  # type: ignore[assignment]
    watch = step.observe(ctx)
    assert watch is not None

    def element(i: int, quote: str, kind: str = "source") -> dict[str, Any]:
        return {"id": f"e{i}", "kind": kind, "label": "x", "anchor": {"quote": quote}}

    elements = [element(1, "the logits"), element(2, "the outputs"), element(3, "x", "concept")]
    elements += [element(i, f"quote {i}") for i in range(4, 8)]

    def partial(count: int) -> SpecPartialEvent:
        return SpecPartialEvent(
            event="spec_partial", request_id="r", spec={"elements": elements[:count]}
        )

    await watch(partial(2))  # e2 may still be being written
    await asyncio.sleep(0)
    assert [text for text, _ in tts.calls] == ["the logits"]
    await watch(partial(3))
    ctx.elements_written = True
    await watch(partial(7))
    await asyncio.sleep(0)
    assert len(tts.calls) == EARLY_READS == 4  # e3 has no source words
    assert [text for text, _ in tts.calls] == ["the logits", "the outputs", "quote 4", "quote 5"]


async def test_a_redraw_skips_the_cache_and_replaces_its_drawing(live_settings: Settings) -> None:
    # The router's model also writes the voice script: enough replies for both, three times.
    replies = _replies(
        live_settings, router=[ROUTE_FLOW] * 6, filler=[ATTENTION_SPEC, ATTENTION_SPEC]
    )
    container, clients = offline_container(live_settings, replies)
    await _run(container, _request())
    again, _ = await _run(container, _request(fresh=True))
    assert _final(again).spec.type == "flow"
    assert len(clients[role_model(live_settings, "filler")].calls) == 2  # drawn again
    assert "redraw asked: cache skipped" in _notes(again)
    third, _ = await _run(container, _request())
    assert "cache hit" in _notes(third)  # the new drawing is the cached one now
