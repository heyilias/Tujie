# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class QuoteAnchor(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    quote: str = Field(..., min_length=3)


class CellAnchor(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    region: str
    row: int = Field(..., ge=0)
    col: int = Field(..., ge=0)
    value: str


class LinesAnchor(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    region: str
    from_line: int = Field(..., ge=1)
    to_line: int = Field(..., ge=1)
    quote: str


class BoxAnchor(BaseModel):
    """
    Part of a figure, chart or image in the selection (a curve, a panel, an axis): [x1, y1, x2, y2] in pixels of the selection's crop, origin top left. Only on a figure region; the checker turns it into a screen box in the grounding.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    box: list[int] = Field(..., max_length=4, min_length=4)


class GlossaryEntry(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    en: str
    zh: str


class Element(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    id: str = Field(..., pattern="^e[0-9]+$", title="ElementId")
    label: str = Field(..., max_length=80)
    term_en: str | None = None
    kind: Literal["source", "added"]
    anchor: QuoteAnchor | CellAnchor | LinesAnchor | BoxAnchor | None = None
    """
    Required when kind is 'source' (enforced by the checker).
    """


class Spec(BaseModel):
    """
    What a model fills and a renderer draws. `body` is validated separately against contracts/visuals/<type>.json.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    version: Literal[1]
    type: Literal[
        "flow",
        "formula",
        "stepper",
        "concept_map",
        "timeline",
        "comparison",
        "table",
        "code_trace",
        "text_card",
        "figure",
    ] = Field(..., title="VisualTypeName")
    language: Literal["zh", "en"] = Field(..., title="Language")
    title: str = Field(..., max_length=120)
    summary: str = Field(..., max_length=400)
    elements: list[Element] = Field(..., max_length=40, min_length=1)
    glossary: list[GlossaryEntry] | None = Field([], validate_default=True)
    body: dict[str, Any]
