from __future__ import annotations

import json
import logging
from typing import Any

from tujie_agent.contracts import Spec
from tujie_agent.gateway import ModelGateway
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import SpecInvalidError, UngroundedError
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.spec_json import parse_spec, salvage_spec
from tujie_agent.pipeline.steps.check import SpecChecker, snap_boxes
from tujie_agent.pipeline.steps.fill import FillStep
from tujie_agent.ports.models import Message

# In a body list, an entry whose one of these keys names a dropped element goes with it (an
# edge from or to it, its callout, its compared item). Any other reference to it (an edge's
# label, a takeaway, a formula's result, a map's centre) is cleared instead.
OWNING_KEYS = ("element_id", "source", "target", "name_id")
KEEP_AT_LEAST = 0.6
"""Ungrounded elements are dropped without a repair call only if this share of them is left."""
MIN_FIGURE_CALLOUTS = 2


def _bridge_flow(edges: list[Any], ids: set[str]) -> list[Any]:
    """A flow's edges with each dropped step bridged over (a -> dropped -> b becomes a -> b), so
    the process still reads end to end."""
    kept = [e for e in edges if isinstance(e, dict)]
    for dropped in sorted(ids):
        into = [e for e in kept if e.get("target") == dropped]
        out = [e for e in kept if e.get("source") == dropped]
        kept = [e for e in kept if dropped not in (e.get("source"), e.get("target"))]
        kept += [
            {"source": a["source"], "target": b["target"]}
            for a in into
            for b in out
            if a["source"] != b["target"]
        ]
    return kept


def _refers(item: Any, ids: set[str]) -> bool:
    if isinstance(item, str):
        return item in ids
    return isinstance(item, dict) and any(item.get(key) in ids for key in OWNING_KEYS)


def _prune(value: Any, ids: set[str]) -> Any:
    if isinstance(value, str):
        return None if value in ids else value
    if isinstance(value, list):
        return [_prune(item, ids) for item in value if not _refers(item, ids)]
    if isinstance(value, dict):
        return {key: _prune(item, ids) for key, item in value.items()}
    return value


def prune_body(body: dict[str, Any], ids: set[str]) -> dict[str, Any]:
    """The body without any reference to the elements `ids`."""
    if isinstance(body.get("steps"), list) and isinstance(body.get("edges"), list):
        body = {**body, "edges": _bridge_flow(body["edges"], ids)}  # a flow
    return {key: _prune(value, ids) for key, value in body.items()}


def drop_elements(spec: Spec, ids: set[str]) -> Spec | None:
    """The spec without those elements and every reference to them, or None if nothing would
    be left."""
    kept = [e for e in spec.elements if e.id not in ids]
    if not kept:
        return None
    return spec.model_copy(update={"elements": kept, "body": prune_body(spec.body, ids)})


def demote_elements(spec: Spec, ids: set[str]) -> Spec:
    """The spec with those elements drawn but not pointed at on the page: kind 'added', no
    anchor. For a formula, whose OCR is often garbled ("xlV1 + bl" for xW1 + b1), a quote the
    model copied from the picture cannot be found in it; the formula is drawn in the card all
    the same."""
    elements = [
        e.model_copy(update={"kind": "added", "anchor": None}) if e.id in ids else e
        for e in spec.elements
    ]
    return spec.model_copy(update={"elements": elements})


def math_source(ctx: RequestContext) -> bool:
    """The selection holds a formula: its OCR is not trusted to find quotes in."""
    return ctx.source is not None and any(r.kind == "formula" for r in ctx.source.regions)


def enough_left(spec: Spec, ids: set[str]) -> bool:
    """Whether the drawing still holds together without the elements `ids`: most elements stay
    and, for a figure, its takeaway and at least two callouts do."""
    total = len(spec.elements)
    if not total or total - len(ids) < KEEP_AT_LEAST * total:
        return False
    if spec.type == "figure":
        callouts = [c for c in spec.body.get("callouts", []) if isinstance(c, dict)]
        left = [c for c in callouts if c.get("element_id") not in ids]
        return spec.body.get("takeaway") not in ids and len(left) >= MIN_FIGURE_CALLOUTS
    return True


log = logging.getLogger(__name__)

MAX_REPAIR_CALLS = 2
"""A second call only when the first repair is still wrong and the budget allows it (Dec 11:
attention's repair added a symbol it never declared, and the selection became a text card)."""


class RepairStep:
    """At most two repair calls to the strong model, told exactly what failed (the parser error,
    the body problems, the quotes not found). If anchors still fail afterwards, the failing
    elements are dropped when the drawing still holds together; otherwise the error goes to the
    fallback policy, which shows a text card."""

    name = "repair"

    def __init__(
        self,
        gateway: ModelGateway,
        fill: FillStep,
        checker: SpecChecker,
        budget_s: float = 20.0,
        second_budget_s: float = 30.0,
    ) -> None:
        self._gateway = gateway
        self._fill = fill
        self._checker = checker
        self._budget_ms = int(budget_s * 1000)
        self._second_budget_ms = int(second_budget_s * 1000)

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
            if self._salvage(ctx):
                return
            raise SpecInvalidError("; ".join(ctx.problems)[:500])
        for call in range(1, MAX_REPAIR_CALLS + 1):
            try:
                await self._repair_once(ctx)
                return
            except (SpecInvalidError, UngroundedError):
                if call == MAX_REPAIR_CALLS or ctx.elapsed_ms() > self._second_budget_ms:
                    if self._salvage(ctx):
                        return
                    raise
                ctx.notes.append(
                    f"repair {call} still had problems: {'; '.join(ctx.problems)[:200]}"
                )

    async def _repair_once(self, ctx: RequestContext) -> None:
        assert ctx.route is not None and ctx.source is not None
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
            ctx.problems = problems
            raise SpecInvalidError("; ".join(problems))
        spec = snap_boxes(spec, ctx)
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

    def _salvage(self, ctx: RequestContext) -> bool:
        """After the last repair: the drawing without the parts the format rejects, if what is
        left passes the checks (better than the text card)."""
        if ctx.route is None or ctx.source is None or not ctx.draft_text:
            log.info("nothing to salvage")
            return False
        spec = salvage_spec(ctx.draft_text, ctx.route.visual_type, ctx.route.language)
        if spec is None:
            return False
        spec = snap_boxes(spec, ctx)
        result = self._checker.check(spec, ctx.source, ctx.ocr_lines)
        if result.problems and result.only_ungrounded:
            failed = {r.element_id for r in result.failed}
            trimmed = drop_elements(spec, failed) if enough_left(spec, failed) else None
            if trimmed is not None:
                spec, result = trimmed, self._checker.check(trimmed, ctx.source, ctx.ocr_lines)
            elif math_source(ctx):
                spec = demote_elements(spec, failed)
                result = self._checker.check(spec, ctx.source, ctx.ocr_lines)
        if result.problems:
            log.info("salvaged drawing still has problems: %s", "; ".join(result.problems)[:300])
            return False
        ctx.spec, ctx.grounding, ctx.problems = spec, result.grounding, []
        ctx.notes.append("salvaged: the parts the format rejects were dropped")
        return True

    def _trim(self, ctx: RequestContext) -> bool:
        """No model call when dropping the ungrounded elements already leaves a sound drawing."""
        if ctx.spec is None or ctx.source is None:
            return False
        result = self._checker.check(ctx.spec, ctx.source, ctx.ocr_lines)
        if not result.problems or not result.only_ungrounded:
            return False
        failed = {r.element_id for r in result.failed}
        names = ", ".join(sorted(failed, key=lambda i: int(i[1:])))
        trimmed = drop_elements(ctx.spec, failed) if enough_left(ctx.spec, failed) else None
        if trimmed is not None:
            retry = self._checker.check(trimmed, ctx.source, ctx.ocr_lines)
            if not retry.problems:
                ctx.spec, ctx.grounding, ctx.problems = trimmed, retry.grounding, []
                ctx.notes.append(
                    f"dropped {len(failed)} ungrounded elements ({names}), no repair call"
                )
                return True
        if math_source(ctx):
            demoted = demote_elements(ctx.spec, failed)
            retry = self._checker.check(demoted, ctx.source, ctx.ocr_lines)
            if not retry.problems:
                ctx.spec, ctx.grounding, ctx.problems = demoted, retry.grounding, []
                ctx.notes.append(f"{names} kept off the page (formula OCR), no repair call")
                return True
        return False


async def _ignore(chunk: str) -> None:
    """The repaired spec is shown once it is checked, not while it is written."""
