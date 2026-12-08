# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class FlowEdge(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    source: str = Field(..., pattern="^e[0-9]+$")
    target: str = Field(..., pattern="^e[0-9]+$")
    label_id: str | None = None


class FlowBody(BaseModel):
    """
    An ordered process. Refers to elements by id only; never carries its own text.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    steps: list[str] = Field(..., max_length=7, min_length=3)
    edges: list[FlowEdge]
    loops: list[FlowEdge] | None = Field([], validate_default=True)
