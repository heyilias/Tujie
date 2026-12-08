# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class CodeStep(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    element_id: str
    """
    element id
    """
    from_line: int = Field(..., ge=1)
    to_line: int = Field(..., ge=1)
    state: dict[str, str | float | bool] | None = None


class CodeTraceBody(BaseModel):
    """
    A code region from the Source, walked through step by step. Code lines always come from the Source; states are the model's walkthrough, shown as example values. The code is never run.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    region: str
    steps: list[CodeStep] = Field(..., max_length=12, min_length=1)
