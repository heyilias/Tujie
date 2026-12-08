"""Visual types known to the agent: body model, prompt file, accepted region kinds, validation.

Adding a visual type: contracts/visuals/<type>.json → codegen →
visuals/<type>.py → register below → prompts/visuals/<type>.v1.md → renderer in the app.
"""

from __future__ import annotations

from tujie_agent.pipeline.plugins import VisualType
from tujie_agent.registry import Registry
from tujie_agent.visuals.figure import FigureVisual
from tujie_agent.visuals.flow import FlowVisual
from tujie_agent.visuals.formula import FormulaVisual
from tujie_agent.visuals.more import (
    CodeTraceVisual,
    ComparisonVisual,
    ConceptMapVisual,
    StepperVisual,
    TableVisual,
    TimelineVisual,
)
from tujie_agent.visuals.text_card import TextCardVisual


def build_visual_registry() -> Registry[str, VisualType]:
    registry: Registry[str, VisualType] = Registry("visuals")
    visuals: tuple[VisualType, ...] = (
        FlowVisual(),
        FormulaVisual(),
        StepperVisual(),
        ConceptMapVisual(),
        TimelineVisual(),
        ComparisonVisual(),
        TableVisual(),
        CodeTraceVisual(),
        TextCardVisual(),
        FigureVisual(),
    )
    for visual in visuals:
        registry.register(visual.name, visual)
    return registry


__all__ = ["build_visual_registry"]
