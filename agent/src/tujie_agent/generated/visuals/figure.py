# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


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
            "line_chart", "bar_chart", "scatter", "heatmap", "diagram", "image", "other"
        ]
        | None
    ) = "other"
    callouts: list[FigureCallout] = Field(..., max_length=7, min_length=1)
    takeaway: str | None = None
    """
    element id of what the figure shows, in one line
    """
