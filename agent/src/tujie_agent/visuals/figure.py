"""The figure visual: a guided tour of a chart, plot or diagram, drawn over the figure itself.

Each callout is one element that points at one part of the figure: a box anchor (a curve, a
panel, an axis) or a quote of one of its labels. The glass lights the parts up one by one while
the voice explains them, then shows the takeaway. The body only orders and tags the callouts;
where they are on screen comes from the grounding, never from the model's word alone.
"""

from __future__ import annotations

from pydantic import BaseModel

from tujie_agent.contracts import FigureBody, RegionKind, Source, Spec
from tujie_agent.visuals.base import find_region, parse_body, unknown_ids


class FigureVisual:
    name: str = "figure"
    body_model: type[BaseModel] = FigureBody
    prompt_file: str = "visuals/figure.v1.md"
    accepts: frozenset[RegionKind] = frozenset({"figure"})

    def validate_body(self, spec: Spec, source: Source | None = None) -> list[str]:
        body, problems = parse_body(FigureBody, spec)
        if not isinstance(body, FigureBody):
            return problems
        ids = [callout.element_id for callout in body.callouts]
        problems += unknown_ids(spec, ids + ([body.takeaway] if body.takeaway else []))
        dupes = sorted({i for i in ids if ids.count(i) > 1})
        problems += [f"callout '{i}' is listed twice" for i in dupes]
        # A takeaway also listed as a callout is fine: it is drawn once, as the takeaway (the
        # board drops it from the callouts), not worth a repair call.
        _, found = find_region(source, body.region, "figure")
        problems += found
        by_id = {element.id: element for element in spec.elements}
        pointing = [i for i in ids if i in by_id and by_id[i].kind == "source" and by_id[i].anchor]
        if ids and not pointing:
            problems.append("no callout points at the figure: anchor at least one (box or quote)")
        return problems
