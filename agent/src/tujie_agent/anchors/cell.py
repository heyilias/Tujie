from __future__ import annotations

from tujie_agent.anchors.normalize import normalize
from tujie_agent.contracts import Anchor, CellAnchor, GroundingResult, Source


class CellChecker:
    """A cell anchor must point at an existing cell of a table region, with the same value."""

    kind = "cell"

    def check(self, element_id: str, anchor: Anchor, source: Source) -> GroundingResult:
        assert isinstance(anchor, CellAnchor)
        region = next((r for r in source.regions if r.id == anchor.region), None)
        if region is None or region.kind != "table" or not region.cells:
            return GroundingResult(element_id=element_id, ok=False, reason="no such table region")
        if anchor.row >= len(region.cells) or anchor.col >= len(region.cells[anchor.row]):
            return GroundingResult(element_id=element_id, ok=False, reason="cell out of range")
        cell = region.cells[anchor.row][anchor.col]
        if normalize(cell.text) != normalize(anchor.value):
            return GroundingResult(element_id=element_id, ok=False, reason="cell value differs")
        boxes = [cell.box] if cell.box is not None else []
        return GroundingResult(element_id=element_id, ok=True, boxes=boxes)
