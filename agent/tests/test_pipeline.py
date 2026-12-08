"""The fixture profile (offline), the check step, and the fallback policy end to end."""

from __future__ import annotations

from tests.conftest import FIXTURES, offline_container, read_json
from tujie_agent.anchors import build_anchor_registry
from tujie_agent.config import Settings
from tujie_agent.contracts import (
    ErrorEvent,
    ExplainRequest,
    QuoteAnchor,
    Source,
    Spec,
    SpecFinalEvent,
)
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus, EventRecorder
from tujie_agent.pipeline.steps import SpecChecker
from tujie_agent.pipeline.steps.check import CheckStep
from tujie_agent.pipeline.steps.publish import PublishStep
from tujie_agent.visuals import build_visual_registry


async def _run(settings: Settings, request: ExplainRequest) -> EventRecorder:
    container, _ = offline_container(settings)
    bus, recorder = EventBus(), EventRecorder()
    bus.subscribe(recorder)
    await container.orchestrator.run(RequestContext(request_id="t1", request=request), bus)
    return recorder


def _with_steps(settings: Settings, steps: list[str]) -> Settings:
    profiles = {**settings.pipeline.profiles, "custom": steps}
    pipeline = settings.pipeline.model_validate(
        {**settings.pipeline.model_dump(), "profiles": profiles, "profile": "custom"}
    )
    return settings.model_copy(update={"pipeline": pipeline})


def _check_step() -> CheckStep:
    return CheckStep(SpecChecker(build_visual_registry(), build_anchor_registry(90), 0.2))


async def test_fixture_profile_emits_routed_spec_done(
    settings: Settings, attention_request: ExplainRequest
) -> None:
    recorder = await _run(settings, attention_request)
    assert [name for name in recorder.names if name != "trace"] == [
        "routed",
        "spec_final",
        "script",
        "done",
    ]
    final = next(e for e in recorder.events if isinstance(e, SpecFinalEvent))
    assert final.grounding and all(result.ok for result in final.grounding)


async def test_fixture_profile_picks_the_spec_paired_with_the_selected_text(
    settings: Settings,
) -> None:
    table_source = read_json(FIXTURES / "sources" / "results_table.json")
    recorder = await _run(
        settings, ExplainRequest(screen_rect=[0, 0, 9, 9], clipboard_text=table_source["text"])
    )
    final = next(e for e in recorder.events if isinstance(e, SpecFinalEvent))
    assert final.spec.type == "table"
    assert final.source is not None and final.source.regions[0].kind == "table"
    assert all(result.ok for result in final.grounding)


async def test_steps_come_from_config(
    settings: Settings, attention_request: ExplainRequest
) -> None:
    recorder = await _run(
        _with_steps(settings, ["ingest", "fixture_spec", "publish"]), attention_request
    )
    assert "check" not in [e.step for e in recorder.events if e.event == "trace"]


async def test_empty_selection_becomes_an_error_event(settings: Settings) -> None:
    recorder = await _run(settings, ExplainRequest(screen_rect=[0, 0, 1, 1]))
    last = recorder.events[-1]
    assert isinstance(last, ErrorEvent)
    assert last.code == "ocr_empty"


async def test_check_records_an_invented_spec_and_publish_refuses_it(
    attention_request: ExplainRequest, attention_spec: Spec, attention_source: Source
) -> None:
    invented = attention_spec.model_copy(deep=True)
    for element in invented.elements:
        element.anchor = QuoteAnchor(quote="something the page never said at all")
    ctx = RequestContext(
        request_id="t", request=attention_request, source=attention_source, spec=invented
    )
    await _check_step().run(ctx, EventBus())
    assert ctx.problems and ctx.problems[0].startswith("ungrounded")

    recorder = EventRecorder()
    bus = EventBus()
    bus.subscribe(recorder)
    try:
        await PublishStep().run(ctx, bus)
    except Exception as error:
        assert type(error).__name__ == "UngroundedError"
    else:
        raise AssertionError("publish sent an ungrounded spec")
    assert recorder.events == []


async def test_check_records_a_body_with_unknown_ids(
    attention_request: ExplainRequest, attention_spec: Spec, attention_source: Source
) -> None:
    broken = attention_spec.model_copy(deep=True)
    broken.body = {**broken.body, "steps": ["e1", "e2", "e99"]}
    ctx = RequestContext(
        request_id="t", request=attention_request, source=attention_source, spec=broken
    )
    await _check_step().run(ctx, EventBus())
    assert any("e99" in problem for problem in ctx.problems)


async def test_an_ungrounded_spec_falls_back_to_a_text_card(
    settings: Settings, attention_request: ExplainRequest, attention_spec: Spec
) -> None:
    """The fixture step returns a spec whose quotes are not in the selected text: check flags it,
    publish refuses it, and the fallback policy turns it into a grounded text card."""
    other = ExplainRequest(
        screen_rect=[0, 0, 9, 9],
        clipboard_text="Photosynthesis turns light into chemical energy. Plants store it as sugar.",
    )
    recorder = await _run(
        _with_steps(settings, ["ingest", "fixture_spec", "check", "publish"]), other
    )
    assert [n for n in recorder.names if n != "trace"] == ["routed", "spec_final", "done"]
    final = next(e for e in recorder.events if isinstance(e, SpecFinalEvent))
    assert final.spec.type == "text_card"
    assert all(result.ok for result in final.grounding)
    notes = [e.note or "" for e in recorder.events if e.event == "trace"]
    assert any("publish failed (ungrounded)" in note for note in notes)
