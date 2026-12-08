"""Anchor checkers: one per anchor kind (quote, cell, lines, box), looked up through a registry."""

from __future__ import annotations

from tujie_agent.anchors.box import BoxChecker
from tujie_agent.anchors.cell import CellChecker
from tujie_agent.anchors.lines import LinesChecker
from tujie_agent.anchors.quote import QuoteChecker
from tujie_agent.contracts import Anchor, BoxAnchor, CellAnchor, LinesAnchor, QuoteAnchor
from tujie_agent.pipeline.plugins import AnchorChecker
from tujie_agent.registry import Registry


def anchor_kind(anchor: Anchor) -> str:
    if isinstance(anchor, QuoteAnchor):
        return "quote"
    if isinstance(anchor, CellAnchor):
        return "cell"
    if isinstance(anchor, LinesAnchor):
        return "lines"
    if isinstance(anchor, BoxAnchor):
        return "box"
    raise TypeError(f"unknown anchor type: {type(anchor).__name__}")


def build_anchor_registry(fuzzy_threshold: int) -> Registry[str, AnchorChecker]:
    registry: Registry[str, AnchorChecker] = Registry("anchors")
    for checker in (QuoteChecker(fuzzy_threshold), CellChecker(), LinesChecker(), BoxChecker()):
        registry.register(checker.kind, checker)
    return registry


__all__ = ["anchor_kind", "build_anchor_registry"]
