# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field, RootModel


class Cell(RootModel[list[int]]):
    root: list[int] = Field(..., max_length=2, min_length=2)
    """
    [row, col], 0-based
    """


class TableFocus(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    element_id: str
    """
    element id
    """
    cells: list[Cell] = Field(..., min_length=1)


class TableBody(BaseModel):
    """
    A table region from the Source, redrawn with key cells highlighted. Cell text always comes from the Source.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    region: str
    header_rows: int | None = Field(1, ge=0, le=3)
    focus: list[TableFocus] = Field(..., max_length=8)
    insights: list[str] | None = Field([], max_length=4)
