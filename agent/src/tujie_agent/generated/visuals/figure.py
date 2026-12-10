# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class CellMark(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    box: list[int] = Field(..., max_length=4, min_length=4)
    """
    [x1, y1, x2, y2] in pixels of the selection's crop, like a box anchor
    """
    grade: Literal["good", "mid", "bad"]
    """
    good: the best on this column's measure; bad: the worst
    """


class FigureCallout(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    element_id: str
    """
    element id
    """
    role: (
        Literal[
            "axis", "legend", "series", "panel", "region", "label", "trend", "other"
        ]
        | None
    ) = "other"
    """
    what part of the figure this callout is
    """
    marks: list[CellMark] | None = Field([], max_length=8, validate_default=True)
    """
    A table's column (or row) graded cell by cell, shown with this callout: each cell's box and how it does on what the column measures.
    """


class FigureBody(BaseModel):
    """
    A guided tour of a figure, chart or diagram in the selection, drawn over the figure itself: each callout points at one part of it (a box anchor, or a quote of one of its labels), in the order a lecturer walks through it, then the takeaway.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    region: str
    """
    id of the figure region
    """
    figure_kind: (
        Literal[
            "line_chart",
            "bar_chart",
            "scatter",
            "heatmap",
            "diagram",
            "image",
            "table",
            "other",
        ]
        | None
    ) = "other"
    callouts: list[FigureCallout] = Field(..., max_length=7, min_length=1)
    takeaway: str | None = None
    """
    element id of what the figure shows, in one line
    """
