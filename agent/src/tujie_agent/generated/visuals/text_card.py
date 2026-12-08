# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class TextCardBody(BaseModel):
    """
    The safe fallback: a few key points, no drawing.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    points: list[str] = Field(..., max_length=5, min_length=1)
