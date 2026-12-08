# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class ComparisonDimension(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    name_id: str
    """
    element id
    """
    values: list[str] = Field(..., max_length=2, min_length=2)


class ComparisonBody(BaseModel):
    """
    Two items compared along a few dimensions.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    items: list[str] = Field(..., max_length=2, min_length=2)
    dimensions: list[ComparisonDimension] = Field(..., max_length=6, min_length=1)
