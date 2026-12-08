# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class ConceptEdge(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    source: str
    """
    element id
    """
    target: str
    """
    element id
    """
    relation_id: str | None = None
    """
    element id
    """


class ConceptMapBody(BaseModel):
    """
    Related concepts and the relations between them.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    nodes: list[str] = Field(..., max_length=12, min_length=4)
    edges: list[ConceptEdge]
    center: str | None = None
    """
    element id
    """
