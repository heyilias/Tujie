from __future__ import annotations

from tujie_agent.contracts import SpecFinalEvent
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import SpecInvalidError, UngroundedError
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.steps.check import UNGROUNDED


class PublishStep:
    """Sends the final spec, with grounding results and the Source, to the app.

    It refuses a spec that `check` found problems with (and `repair` did not fix): the error goes
    to the fallback policy, which publishes a text card instead.
    """

    name = "publish"

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        if ctx.spec is None:
            raise SpecInvalidError("; ".join(ctx.problems) or "nothing to publish")
        if ctx.source is None:
            # The app's table/code renderers and Source tab need it: never send spec_final without.
            raise SpecInvalidError("publish ran before ingest built a Source")
        if ctx.problems:
            ungrounded = all(p.startswith(UNGROUNDED) for p in ctx.problems)
            raise (UngroundedError if ungrounded else SpecInvalidError)("; ".join(ctx.problems))
        await bus.publish(
            SpecFinalEvent(
                event="spec_final",
                request_id=ctx.request_id,
                spec=ctx.spec,
                grounding=ctx.grounding,
                source=ctx.source,
            )
        )
        ctx.published = True
