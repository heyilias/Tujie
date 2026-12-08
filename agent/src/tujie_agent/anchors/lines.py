from __future__ import annotations

from tujie_agent.anchors.normalize import normalize
from tujie_agent.contracts import Anchor, GroundingResult, LinesAnchor, Source


class LinesChecker:
    """A lines anchor must point at existing lines of a code region that contain its quote."""

    kind = "lines"

    def check(self, element_id: str, anchor: Anchor, source: Source) -> GroundingResult:
        assert isinstance(anchor, LinesAnchor)
        region = next((r for r in source.regions if r.id == anchor.region), None)
        if region is None or region.kind != "code" or not region.lines:
            return GroundingResult(element_id=element_id, ok=False, reason="no such code region")
        if not 1 <= anchor.from_line <= anchor.to_line <= len(region.lines):
            return GroundingResult(element_id=element_id, ok=False, reason="lines out of range")
        block = "\n".join(region.lines[anchor.from_line - 1 : anchor.to_line])
        if normalize(anchor.quote) not in normalize(block):
            return GroundingResult(
                element_id=element_id, ok=False, reason="quote not in those lines"
            )
        return GroundingResult(element_id=element_id, ok=True)
