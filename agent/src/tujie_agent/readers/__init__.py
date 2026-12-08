"""Content readers: one per region kind, looked up through a registry.

Adding a reader: write readers/<kind>.py with a class that satisfies ContentReader, then add it
to `build_reader_registry` below.
"""

from __future__ import annotations

from tujie_agent.contracts import Region, RegionKind
from tujie_agent.pipeline.plugins import ContentReader
from tujie_agent.readers.classify import split_blocks
from tujie_agent.readers.code import CodeReader
from tujie_agent.readers.formula import FigureReader, FormulaReader, needs_vision
from tujie_agent.readers.table import TableReader
from tujie_agent.readers.text import TextReader
from tujie_agent.registry import Registry


def build_reader_registry(source_chars: int) -> Registry[RegionKind, ContentReader]:
    registry: Registry[RegionKind, ContentReader] = Registry("readers")
    for reader in (
        TextReader(source_chars),
        TableReader(source_chars),
        CodeReader(),
        FormulaReader(),
        FigureReader(),
    ):
        registry.register(reader.kind, reader)
    return registry


def region_text(region: Region) -> str:
    """What a region contributes to Source.text (which quote anchors are checked against)."""
    if region.kind == "figure":
        return ""
    if region.kind == "formula":
        return region.text or region.latex or ""
    return region.text or ""


def compose_text(regions: list[Region], max_chars: int) -> str:
    return "\n\n".join(t for t in (region_text(r) for r in regions) if t)[:max_chars]


__all__ = ["build_reader_registry", "compose_text", "needs_vision", "region_text", "split_blocks"]
