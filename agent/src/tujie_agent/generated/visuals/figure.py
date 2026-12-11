# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class WorkedNumbers(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    vars: dict[str, float]
    """
    symbol -> value, e.g. {"n": 1000, "d": 512}
    """
    note: str = Field(..., max_length=80)
    """
    the example in words: "a 1,000-word sentence, vectors of size 512"
    """


class NumberBar(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    label: str = Field(..., max_length=40)
    """
    the row: "Self-Attention"
    """
    expr: str = Field(..., max_length=60)
    """
    the cell as a plain expression of body.example's symbols or a number: "n^2*d", "log_k(n)", "n/r", "1", "91.2"
    """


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
    bars: list[NumberBar] | None = Field([], max_length=6, validate_default=True)
    """
    With body.example: this column's cells as numbers, one bar per row, raced in the card while the column is said.
    """
    marks: list[CellMark] | None = Field([], max_length=12, validate_default=True)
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
    example: WorkedNumbers | None = None
    """
    A table of formulas or numbers: realistic values for its symbols, so each column's cells can be shown as real numbers (the app computes them from the callouts' bars).
    """
