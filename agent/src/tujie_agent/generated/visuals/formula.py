# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class FormulaVariable(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    symbol: str = Field(..., pattern="^[A-Za-z_][A-Za-z0-9_]*$")
    element_id: str
    """
    element id
    """
    min: float
    max: float
    default: float
    step: float | None = None
    unit: str | None = None


class FormulaPlot(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    x: str
    """
    symbol on the x axis
    """
    points: int | None = Field(120, ge=10, le=400)


class FormulaBody(BaseModel):
    """
    A formula with a slider per variable and an optional live plot. `expression` uses mathjs syntax (^ for powers, sqrt(), exp(), log()); the agent checks it with sympy after converting ^ to **.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    latex: str | None = None
    """
    For display only.
    """
    expression: str = Field(..., max_length=200, min_length=1)
    result_element_id: str | None = None
    """
    element id
    """
    variables: list[FormulaVariable] = Field(..., max_length=4, min_length=1)
    plot: FormulaPlot | None = None
