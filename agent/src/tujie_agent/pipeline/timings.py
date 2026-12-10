"""Per-request milestone timings, measured where the user feels them: when each event goes out.

An observer on the request's EventBus (no step knows about it). The orchestrator puts the
result on the `done` event, the benchmark (scripts/bench_latency.py) prints it.
"""

from __future__ import annotations

from tujie_agent.contracts import ScriptEvent, StreamEvent, Timings
from tujie_agent.pipeline.context import RequestContext

_FIRST: dict[str, str] = {
    "routed": "routed_ms",
    "hook": "hook_ms",
    "spec_partial": "first_partial_ms",
    "spec_final": "spec_final_ms",
    "audio": "first_audio_ms",
}


def _milestone(event: StreamEvent) -> str | None:
    if isinstance(event, ScriptEvent):
        # A script sent before the narrator has written anything (only the source words to
        # read) is not the script milestone: the first written explanation is.
        return "first_script_ms" if any(s.say for s in event.segments) else None
    return _FIRST.get(event.event)


class Milestones:
    """Subscribe it to a request's bus; it notes when each milestone is first reached."""

    def __init__(self, ctx: RequestContext) -> None:
        self._ctx = ctx
        self.ms: dict[str, int] = {}

    async def __call__(self, event: StreamEvent) -> None:
        key = _milestone(event)
        if key is not None and key not in self.ms:
            self.ms[key] = self._ctx.elapsed_ms()

    def timings(self, done_ms: int) -> Timings:
        return Timings.model_validate({**self.ms, "done_ms": done_ms})
