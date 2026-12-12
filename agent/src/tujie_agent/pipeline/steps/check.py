from __future__ import annotations

from collections import Counter
from collections.abc import Sequence
from dataclasses import dataclass, field

from tujie_agent.anchors import anchor_kind
from tujie_agent.contracts import GroundingResult, Source, Spec
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.figure_snap import snap_figure_boxes
from tujie_agent.pipeline.line_boxes import add_line_boxes
from tujie_agent.pipeline.plugins import AnchorChecker, VisualType
from tujie_agent.pipeline.table_grid import snap_table_boxes
from tujie_agent.ports.ocr import OcrLine
from tujie_agent.registry import Registry

UNGROUNDED = "ungrounded"


@dataclass
class CheckResult:
    grounding: list[GroundingResult] = field(default_factory=list)
    problems: list[str] = field(default_factory=list)
    """Body problems, and one 'ungrounded: ...' line if too many anchors failed."""

    @property
    def failed(self) -> list[GroundingResult]:
        return [r for r in self.grounding if not r.ok]

    @property
    def only_ungrounded(self) -> bool:
        return bool(self.problems) and all(p.startswith(UNGROUNDED) for p in self.problems)


class SpecChecker:
    """Deterministic, no model: validates the body for its type and
    checks every anchor against the Source. Shared by `check` and `repair`."""

    def __init__(
        self,
        visuals: Registry[str, VisualType],
        anchors: Registry[str, AnchorChecker],
        max_ungrounded_ratio: float,
    ) -> None:
        self._visuals = visuals
        self._anchors = anchors
        self._max_ratio = max_ungrounded_ratio

    def check(self, spec: Spec, source: Source, ocr_lines: Sequence[OcrLine] = ()) -> CheckResult:
        """`ocr_lines` (an OCR'd selection) give grounded anchors their screen boxes."""
        if spec.type not in self._visuals:
            return CheckResult(problems=[f"visual type '{spec.type}' is not built"])
        problems = self._visuals.get(spec.type).validate_body(spec, source)
        dupes = [i for i, n in Counter(e.id for e in spec.elements).items() if n > 1]
        problems += [f"element id '{i}' is used twice" for i in dupes]

        results: list[GroundingResult] = []
        for element in spec.elements:
            if element.kind == "added":
                results.append(GroundingResult(element_id=element.id, ok=True, reason="added"))
            elif element.anchor is None:
                results.append(GroundingResult(element_id=element.id, ok=False, reason="no anchor"))
            else:
                checker = self._anchors.get(anchor_kind(element.anchor))
                results.append(checker.check(element.id, element.anchor, source))

        sourced = [r for r in results if r.reason != "added"]
        failed = [r for r in sourced if not r.ok]
        if sourced and len(failed) / len(sourced) > self._max_ratio:
            by_id = {e.id: e for e in spec.elements}
            details = "; ".join(
                f"{r.element_id} ({r.reason}): {by_id[r.element_id].anchor!r}" for r in failed
            )
            problems.append(
                f"{UNGROUNDED}: {len(failed)} of {len(sourced)} anchors fail: {details}"
            )
        results = add_line_boxes(results, spec, source.text, list(ocr_lines))
        return CheckResult(grounding=results, problems=problems)


def table_kind(spec: Spec, ctx: RequestContext) -> Spec:
    """A figure tour of a region that is surely a table is a table's tour, whatever kind the
    filler wrote: the same table is drawn the same way every time."""
    region = spec.body.get("region") if spec.type == "figure" else None
    main = ctx.route.main_region if ctx.route else None
    if spec.type != "figure" or not ({region, main} & ctx.table_figures):
        return spec
    if spec.body.get("figure_kind") == "table":
        return spec
    return spec.model_copy(update={"body": {**spec.body, "figure_kind": "table"}})


def snap_boxes(spec: Spec, ctx: RequestContext) -> Spec:
    """The model's boxes onto what the crop shows: a table tour's onto the table's grid, a
    figure tour's onto the figure's words and drawn blocks."""
    if ctx.source is None:
        return spec
    spec = table_kind(spec, ctx)
    spec = snap_table_boxes(spec, ctx.source, ctx.ocr_lines)
    return snap_figure_boxes(spec, ctx.source, ctx.ocr_lines, ctx.request.crop_png_base64)


class CheckStep:
    """Records what is wrong with the spec in ctx.problems; `repair` acts on it and `publish`
    refuses a spec that still has problems."""

    name = "check"

    def __init__(self, checker: SpecChecker) -> None:
        self._checker = checker

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        if ctx.spec is None or ctx.source is None:
            if not ctx.problems:
                ctx.problems = ["no spec to check"]
            return
        if not ctx.cache_hit:  # a cached spec was snapped when it was made
            ctx.spec = snap_boxes(ctx.spec, ctx)
        result = self._checker.check(ctx.spec, ctx.source, ctx.ocr_lines)
        ctx.grounding = result.grounding
        ctx.problems = result.problems
        failed = len(result.failed)
        if failed:
            ctx.notes.append(f"{failed} of {len(result.grounding)} anchors not found")
        if result.problems:
            # In the trace, so a repair can be traced back to what the filler got wrong.
            ctx.notes.append("problems: " + "; ".join(result.problems)[:300])
