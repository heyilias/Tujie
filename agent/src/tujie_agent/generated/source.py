# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Cell(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    text: str
    box: list[int] | None = Field(None, max_length=4, min_length=4)


class Region(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    id: str = Field(..., pattern="^r[0-9]+$")
    kind: Literal["text", "formula", "table", "code", "figure"] = Field(
        ..., title="RegionKind"
    )
    box: list[int] = Field(..., max_length=4, min_length=4, title="Box")
    """
    Screen rectangle in pixels: [x1, y1, x2, y2].
    """
    supported: bool | None = True
    text: str | None = None
    """
    The region's words. For a figure: the labels OCR found in it (axes, legend, caption), if any.
    """
    latex: str | None = None
    cells: list[list[Cell]] | None = None
    lines: list[str] | None = None
    """
    Code lines, 1-based when referenced by an anchor.
    """
    language: str | None = None
    """
    Programming language of a code region.
    """


class Source(BaseModel):
    """
    What the user selected, after ingest. Built by the agent, never by a model.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    source_id: str
    """
    sha256 of the normalised text.
    """
    origin: Literal["clipboard", "ocr"]
    text: str
    regions: list[Region]
    screen_rect: list[int] = Field(..., max_length=4, min_length=4, title="Box")
    """
    Screen rectangle in pixels: [x1, y1, x2, y2].
    """
    document_id: str
    question: str | None = None
