# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class StepperStep(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    element_id: str
    """
    element id
    """
    state: dict[str, str | float | bool]
    """
    Variable name -> value shown at this step.
    """
    highlight: list[str] | None = []


class StepperBody(BaseModel):
    """
    An algorithm shown step by step, with the state after each step.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    initial_state: dict[str, str | float | bool]
    """
    Variable name -> value shown at this step.
    """
    steps: list[StepperStep] = Field(..., max_length=10, min_length=1)
