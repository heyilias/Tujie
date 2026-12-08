"""Speed: milestone timings, router skip, voice right after the drawing, warm connections."""

from __future__ import annotations

from tests.conftest import offline_container
from tests.test_live_pipeline import ATTENTION_SPEC, ROUTE_FLOW, SCRIPT, _replies, _request, _run
from tujie_agent.adapters.voice import FakeTts
from tujie_agent.config import Settings
from tujie_agent.container import Adapters
from tujie_agent.contracts import DoneEvent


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
