"""The one place the agent imports contract models from.

Everything re-exported here is generated from ../contracts by `scripts/codegen.py`.
To change a type, change the JSON schema and re-run codegen; never edit generated/.
"""

from typing import Literal

from tujie_agent.generated.api import (
    ExplainAccepted,
    ExplainRequest,
    FollowupRequest,
    GlossaryResponse,
    HealthResponse,
    VoiceRequest,
    VoiceResult,
)
from tujie_agent.generated.events import (
    AudioEvent,
    DoneEvent,
    ErrorEvent,
    HookEvent,
    GroundedWord,
    GroundingResult,
    Lesson,
    Motion,
    RoutedEvent,
    ScriptEvent,
    ScriptSegment,
    SpecFinalEvent,
    SpecPartialEvent,
    Timings,
    TraceEvent,
    WordMark,
)
from tujie_agent.generated.source import Cell, Region, Source
from tujie_agent.generated.spec import (
    BoxAnchor,
    CellAnchor,
    Element,
    GlossaryEntry,
    LinesAnchor,
    QuoteAnchor,
    Spec,
)
from tujie_agent.generated.visuals.code_trace import CodeTraceBody
from tujie_agent.generated.visuals.comparison import ComparisonBody
from tujie_agent.generated.visuals.concept_map import ConceptMapBody
from tujie_agent.generated.visuals.figure import FigureBody, FigureCallout
from tujie_agent.generated.visuals.flow import FlowBody, FlowEdge
from tujie_agent.generated.visuals.formula import FormulaBody
from tujie_agent.generated.visuals.stepper import StepperBody
from tujie_agent.generated.visuals.table import TableBody
from tujie_agent.generated.visuals.text_card import TextCardBody
from tujie_agent.generated.visuals.timeline import TimelineBody

PROTOCOL_VERSION = 1

# Codegen inlines these enums into the models; named aliases are kept here for type hints.
# tests/test_wiring.py fails if they ever drift from contracts/common.json.
Language = Literal["zh", "en"]
RegionKind = Literal["text", "formula", "table", "code", "figure"]
VisualTypeName = Literal[
    "flow",
    "formula",
    "stepper",
    "concept_map",
    "timeline",
    "comparison",
    "table",
    "code_trace",
    "text_card",
    "figure",
]

StreamEvent = (
    RoutedEvent
    | SpecPartialEvent
    | SpecFinalEvent
    | ScriptEvent
    | HookEvent
    | AudioEvent
    | TraceEvent
    | DoneEvent
    | ErrorEvent
)
Anchor = QuoteAnchor | CellAnchor | LinesAnchor | BoxAnchor

__all__ = [
    "PROTOCOL_VERSION",
    "Anchor",
    "AudioEvent",
    "BoxAnchor",
    "Cell",
    "CellAnchor",
    "CodeTraceBody",
    "ComparisonBody",
    "ConceptMapBody",
    "DoneEvent",
    "Element",
    "ErrorEvent",
    "HookEvent",
    "ExplainAccepted",
    "ExplainRequest",
    "FigureBody",
    "FigureCallout",
    "FlowBody",
    "FlowEdge",
    "FollowupRequest",
    "FormulaBody",
    "GlossaryEntry",
    "GlossaryResponse",
    "GroundedWord",
    "GroundingResult",
    "HealthResponse",
    "Language",
    "Lesson",
    "LinesAnchor",
    "Motion",
    "QuoteAnchor",
    "Region",
    "RegionKind",
    "RoutedEvent",
    "ScriptEvent",
    "ScriptSegment",
    "Source",
    "Spec",
    "SpecFinalEvent",
    "SpecPartialEvent",
    "StepperBody",
    "StreamEvent",
    "TableBody",
    "TextCardBody",
    "TimelineBody",
    "Timings",
    "TraceEvent",
    "VisualTypeName",
    "VoiceRequest",
    "VoiceResult",
    "WordMark",
]
