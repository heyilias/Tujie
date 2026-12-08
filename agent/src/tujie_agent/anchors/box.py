"""Box anchors: an element that points at part of a figure (a curve, a panel, an axis).

Figures carry little text, so a quote can't say where "the blue curve" is. A box anchor gives
`[x1, y1, x2, y2]` in pixels of the selection's crop. It is grounded only if it really points at
a figure in the selection:

- the source is a picture with a figure region in it (never clipboard text, never plain text);
- the box is a real rectangle (not a line, not a dot), inside the crop;
- the box's centre lies on a figure region.

The result carries the box in screen pixels, like a quote's line boxes, so the glass lights up
that part of the figure the same way it lights up words.
"""

from __future__ import annotations

from tujie_agent.contracts import Anchor, BoxAnchor, GroundingResult, Source

MIN_SIDE_PX = 4
"""A box thinner than this is a line or a dot, not a part of a figure."""


class BoxChecker:
    kind = "box"

    def check(self, element_id: str, anchor: Anchor, source: Source) -> GroundingResult:
        assert isinstance(anchor, BoxAnchor)

        def fail(reason: str) -> GroundingResult:
            return GroundingResult(element_id=element_id, ok=False, reason=reason)

        figures = [r for r in source.regions if r.kind == "figure"]
        if source.origin != "ocr" or not figures:
            return fail("box anchor on a text-only source: quote the text instead")
        x1, y1, x2, y2 = anchor.box
        if x2 - x1 < MIN_SIDE_PX or y2 - y1 < MIN_SIDE_PX:
            return fail("box is degenerate (needs x1 < x2 and y1 < y2, a few pixels each)")
        left, top, right, bottom = source.screen_rect
        width, height = right - left, bottom - top
        if x1 < 0 or y1 < 0 or x2 > width or y2 > height:
            return fail(f"box is outside the {width} x {height} selection")
        screen = [x1 + left, y1 + top, x2 + left, y2 + top]
        cx, cy = (screen[0] + screen[2]) / 2, (screen[1] + screen[3]) / 2
        on_figure = any(r.box[0] <= cx <= r.box[2] and r.box[1] <= cy <= r.box[3] for r in figures)
        if not on_figure:
            return fail("box is not on a figure region: quote the text instead")
        return GroundingResult(element_id=element_id, ok=True, boxes=[screen])
