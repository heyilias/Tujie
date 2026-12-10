"""Runs the configured list of steps in order. Only this class knows the order.

Adding, removing or reordering steps is a change to `pipeline.profiles` in config.yaml.

Failures go through `fallback_policy`:
- before the answer is published, a failure whose policy fallback is `text_card` replaces the
  spec with a text card built from the Source, and the remaining steps run on it;
- other failures end the request with an `error` event;
- after `spec_final` is out (narration, remembering), a failure is only noted in the trace: the
  drawing the user already sees is never taken away.
"""

from __future__ import annotations

import logging
import time
from collections.abc import Sequence
from typing import Protocol

from tujie_agent.contracts import DoneEvent, ErrorEvent, TraceEvent
from tujie_agent.pipeline import fallback_policy
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import TuJieError
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.plugins import Step
from tujie_agent.pipeline.timings import Milestones

log = logging.getLogger(__name__)


class Fallback(Protocol):
    def apply(self, ctx: RequestContext) -> bool:
        """Puts a fallback answer in ctx; False if none could be made."""
        ...


class Orchestrator:
    def __init__(self, steps: Sequence[Step], fallback: Fallback | None = None) -> None:
        self._steps = list(steps)
        self._fallback = fallback

    @property
    def step_names(self) -> list[str]:
        return [step.name for step in self._steps]

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        milestones = Milestones(ctx)
        bus.subscribe(milestones)
        for step in self._steps:
            # A later step may watch the events of earlier ones (the voice starts on the first
            # elements while the filler is still writing).
            observe = getattr(step, "observe", None)
            watcher = observe(ctx) if callable(observe) else None
            if watcher is not None:
                bus.subscribe(watcher)
        for step in self._steps:
            started = time.perf_counter()
            cost_before, calls_before, notes_before = ctx.cost_cny, len(ctx.calls), len(ctx.notes)
            try:
                await step.run(ctx, bus)
            except Exception as error:
                if not await self._recover(ctx, bus, step.name, error):
                    return
                if not ctx.published and ctx.fallback_used:
                    # Run the failed step once more on the fallback answer (publish sends it;
                    # fill and repair see there is nothing left to do).
                    try:
                        await step.run(ctx, bus)
                    except Exception as again:
                        await self._fail(ctx, bus, step.name, again)
                        return
            calls = ctx.calls[calls_before:]
            notes = ctx.notes[notes_before:]
            await bus.publish(
                TraceEvent(
                    event="trace",
                    request_id=ctx.request_id,
                    step=step.name,
                    model=", ".join(dict.fromkeys(c.model for c in calls)) or None,
                    ms=int((time.perf_counter() - started) * 1000),
                    tokens_in=sum(c.tokens_in for c in calls),
                    tokens_out=sum(c.tokens_out for c in calls),
                    cost_cny=round(max(ctx.cost_cny - cost_before, 0.0), 6),
                    note="; ".join(notes)[:300] or None,
                )
            )
            if ctx.finished:
                break

        await self._settle(ctx)
        total_ms = ctx.elapsed_ms()
        await bus.publish(
            DoneEvent(
                event="done",
                request_id=ctx.request_id,
                total_ms=total_ms,
                total_cost_cny=round(ctx.cost_cny, 6),
                timings=milestones.timings(total_ms),
            )
        )

    @staticmethod
    async def _settle(ctx: RequestContext) -> None:
        """Waits for work steps left running (they catch their own errors; this is a guard), and
        stops any early clip nobody used."""
        for clip in ctx.early_clips.values():
            clip.cancel()
        ctx.early_clips.clear()
        for task in ctx.background:
            try:
                await task
            except Exception as error:
                log.warning("request=%s background work failed", ctx.request_id, exc_info=error)
                ctx.notes.append(f"background work failed ({type(error).__name__})")
        ctx.background.clear()

    async def _recover(
        self, ctx: RequestContext, bus: EventBus, step: str, error: Exception
    ) -> bool:
        """True if the run can go on, False if it ended with an error event."""
        decision = fallback_policy.decide(error)
        code = error.code if isinstance(error, TuJieError) else "internal"
        # Expected failures (typed) are logged in one line; anything else with its traceback.
        log.warning(
            "request=%s step=%s code=%s: %s",
            ctx.request_id,
            step,
            code,
            error,
            exc_info=None if isinstance(error, TuJieError) else error,
        )
        if ctx.published:
            ctx.notes.append(f"{step} failed ({code}); the answer stays as shown")
            return True
        if (
            decision.fallback == "text_card"
            and self._fallback is not None
            and ctx.fallback_used is None
            and self._fallback.apply(ctx)
        ):
            detail = error.message[:160] if isinstance(error, TuJieError) else code
            ctx.notes.append(f"{step} failed ({code}): {detail}; showing a text card")
            return True
        await self._fail(ctx, bus, step, error)
        return False

    async def _fail(self, ctx: RequestContext, bus: EventBus, step: str, error: Exception) -> None:
        decision = fallback_policy.decide(error)
        code = error.code if isinstance(error, TuJieError) else "internal"
        await bus.publish(
            ErrorEvent(
                event="error",
                request_id=ctx.request_id,
                code=code,
                message=decision.user_message,
                fallback=decision.fallback if ctx.fallback_used else None,
            )
        )
