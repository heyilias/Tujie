from __future__ import annotations

import json

from tujie_agent.contracts import Spec
from tujie_agent.gateway import ModelGateway
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import SpecInvalidError, UngroundedError
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.spec_json import parse_spec
from tujie_agent.pipeline.steps.check import SpecChecker
from tujie_agent.pipeline.steps.fill import FillStep
from tujie_agent.ports.models import Message


def drop_elements(spec: Spec, ids: set[str]) -> Spec | None:
    """The spec without those elements, or None if nothing would be left."""
    kept = [e for e in spec.elements if e.id not in ids]
    if not kept:
        return None
    return spec.model_copy(update={"elements": kept})


class RepairStep:
    """At most one repair call to the strong model, told exactly what failed (the parser error,
    the body problems, the quotes not found). If anchors still fail afterwards, the failing
    elements are dropped when the drawing still holds together; otherwise the error goes to the
    fallback policy, which shows a text card."""

    name = "repair"

    def __init__(
        self, gateway: ModelGateway, fill: FillStep, checker: SpecChecker, budget_s: float = 20.0
    ) -> None:
        self._gateway = gateway
        self._fill = fill
        self._checker = checker
        self._budget_ms = int(budget_s * 1000)

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        if not ctx.problems or ctx.repaired:
            return
        if ctx.source is None or ctx.route is None:
            raise SpecInvalidError("repair ran before ingest and route")
        ctx.repaired = True
        if self._trim(ctx):
            return
        if ctx.elapsed_ms() > self._budget_ms:
            ctx.notes.append(f"no repair after {ctx.elapsed_ms()} ms (budget {self._budget_ms} ms)")
            raise SpecInvalidError("; ".join(ctx.problems)[:500])
        messages = self._fill.messages(ctx)
        messages += [
            Message(role="assistant", content=ctx.draft_text or "(no reply)"),
            Message(
                role="user",
                content=(
                    "That spec has problems:\n- "
                    + "\n- ".join(ctx.problems)
                    + "\n\nReturn the corrected spec as one JSON object. Every quote must be "
                    "copied exactly from source.text; elements not in the source must have kind "
                    "'added'. "
                    + json.dumps({"visual_type": ctx.route.visual_type}, ensure_ascii=False)
                ),
            ),
        ]
        # Streamed, so it gets the filler's first-token and stream limits: a whole spec takes
        # longer than one call's limit (on OpenDev ~10 s for ~550 tokens).
        completion = await self._gateway.stream("filler", messages, on_text=_ignore)
        ctx.record(completion)
        ctx.draft_text = completion.text
        spec, problems = parse_spec(completion.text, ctx.route.visual_type, ctx.route.language)
        if spec is None:
            raise SpecInvalidError("; ".join(problems))
        result = self._checker.check(spec, ctx.source, ctx.ocr_lines)
        if result.problems and result.only_ungrounded:
            trimmed = drop_elements(spec, {r.element_id for r in result.failed})
            if trimmed is not None:
                retry = self._checker.check(trimmed, ctx.source, ctx.ocr_lines)
                if not retry.problems:
                    ctx.notes.append(f"dropped {len(result.failed)} ungrounded elements")
                    spec, result = trimmed, retry
        ctx.spec, ctx.grounding, ctx.problems = spec, result.grounding, result.problems
        if result.problems:
            error = UngroundedError if result.only_ungrounded else SpecInvalidError
            raise error("; ".join(result.problems)[:500])
        ctx.notes.append("repaired")

    def _trim(self, ctx: RequestContext) -> bool:
        """No model call when dropping the ungrounded elements already leaves a sound drawing."""
        if ctx.spec is None or ctx.source is None:
            return False
        result = self._checker.check(ctx.spec, ctx.source, ctx.ocr_lines)
        if not result.problems or not result.only_ungrounded:
            return False
        trimmed = drop_elements(ctx.spec, {r.element_id for r in result.failed})
        if trimmed is None:
            return False
        retry = self._checker.check(trimmed, ctx.source, ctx.ocr_lines)
        if retry.problems:
            return False
        ctx.spec, ctx.grounding, ctx.problems = trimmed, retry.grounding, []
        ctx.notes.append(f"dropped {len(result.failed)} ungrounded elements (no repair call)")
        return True


async def _ignore(chunk: str) -> None:
    """The repaired spec is shown once it is checked, not while it is written."""
