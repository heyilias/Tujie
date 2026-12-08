"""Content readers: one per region kind, looked up through a registry.

Adding a reader: write readers/<kind>.py with a class that satisfies ContentReader, then add it
to `build_reader_registry` below.
"""

from __future__ import annotations

import hashlib

from tujie_agent.anchors.normalize import normalize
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
    if region.kind == "formula":
        return region.text or region.latex or ""
    return region.text or ""


def source_id(text: str, regions: list[Region], image_png_base64: str | None) -> str:
    """sha256 of the normalised text; with a figure in the selection, of its picture too: two
    charts can share their labels (or have none), and box anchors are pixels of that picture."""
    key = normalize(text)
    if image_png_base64 and any(region.kind == "figure" for region in regions):
        key += "|figure:" + hashlib.sha256(image_png_base64.encode()).hexdigest()
    return hashlib.sha256(key.encode()).hexdigest()


def compose_text(regions: list[Region], max_chars: int) -> str:
    return "\n\n".join(t for t in (region_text(r) for r in regions) if t)[:max_chars]


__all__ = [
    "build_reader_registry",
    "compose_text",
    "needs_vision",
    "region_text",
    "source_id",
    "split_blocks",
]
