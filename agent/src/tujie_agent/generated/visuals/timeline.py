# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class TimelineEvent(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    element_id: str
    """
    element id
    """
    date_text: str = Field(..., max_length=40)


class TimelineBody(BaseModel):
    """
    Events in order. Array order is time order.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    events: list[TimelineEvent] = Field(..., max_length=10, min_length=3)
