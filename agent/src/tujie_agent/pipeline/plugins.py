"""Plug-in interfaces of the pipeline (strategy pattern). Each kind has its own registry."""

from __future__ import annotations

from typing import Protocol

from pydantic import BaseModel

from tujie_agent.contracts import (
    Anchor,
    GroundingResult,
    Region,
    RegionKind,
    Source,
    Spec,
)
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus
from tujie_agent.ports.ocr import RawRegion


class Step(Protocol):
    """One stage of the pipeline. Reads and writes the context; may publish events."""

    name: str

    async def run(self, ctx: RequestContext, bus: EventBus) -> None: ...


class ContentReader(Protocol):
    """Turns one kind of region (text, formula, table, code, figure) into a Source region.

    A reader may return a region of another kind when its own reading fails (a table whose
    structure is not recognised comes back as text).
    """

    kind: RegionKind

    async def read(self, raw: RawRegion, region_id: str) -> Region: ...


class AnchorChecker(Protocol):
    """Checks one kind of anchor (quote, cell, lines) against the Source."""

    kind: str

    def check(self, element_id: str, anchor: Anchor, source: Source) -> GroundingResult: ...


class VisualType(Protocol):
    """Everything the agent knows about one visual type. The renderer lives in the app."""

    name: str
    body_model: type[BaseModel]
    prompt_file: str
    accepts: frozenset[RegionKind]

    def validate_body(self, spec: Spec, source: Source | None) -> list[str]:
        """Returns problems; an empty list means the body is valid."""
        ...
