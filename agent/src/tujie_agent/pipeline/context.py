from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass, field

from tujie_agent.contracts import (
    ExplainRequest,
    FollowupRequest,
    GroundingResult,
    Language,
    Lesson,
    ScriptSegment,
    Source,
    Spec,
    VisualTypeName,
)
from tujie_agent.pipeline.inline_narration import InlineNarration
from tujie_agent.pipeline.script_feed import ScriptFeed
from tujie_agent.ports.models import Completion
from tujie_agent.ports.ocr import OcrLine
from tujie_agent.ports.voice import SpeechClip


@dataclass
class Route:
    visual_type: VisualTypeName
    language: Language
    level: str = "standard"
    main_region: str | None = None
    needs_vision: bool = False
    reason: str = ""
    choices: tuple[VisualTypeName, ...] = ()
    """Non-empty: no router call, the filler picks the type from these in its own reply (and
    `fill` sends `routed`); `visual_type` is then the fallback until it has."""


@dataclass
class RequestContext:
    """Shared state of one request. Steps read and write it; they never call each other."""

    request_id: str
    request: ExplainRequest
    default_language: Language = "en"
    followup: FollowupRequest | None = None
    """Set when this request follows up an earlier one (Example, a question, a language switch)."""
    previous_spec: Spec | None = None
    """The spec of the explanation being followed up."""
    source: Source | None = None
    ocr_lines: list[OcrLine] = field(default_factory=list)
    """OCR lines with their screen boxes, in reading order; `check` turns anchors into boxes."""
    table_figures: set[str] = field(default_factory=set)
    """Ids of figure regions that are surely tables (a screenshot of a table, toured on the
    picture): their tour is a table's (`figure_kind: "table"`)."""
    crops: dict[str, bytes] = field(default_factory=dict)
    """In-memory crops of formula regions that need the vision model, by region id."""
    route: Route | None = None
    cache_key: str | None = None
    cache_hit: bool = False
    draft_text: str = ""
    """The filler's raw reply, kept for the repair call."""
    spec: Spec | None = None
    grounding: list[GroundingResult] = field(default_factory=list)
    script: list[ScriptSegment] = field(default_factory=list)
    """The narration script (read, say, note per element), written after publish."""
    hook: str | None = None
    """The first sentence, written by `hook` while the drawing is built; the lesson keeps it."""
    lesson: Lesson | None = None
    """The narrator's hook and analogy, once written; sent with every later `script` event."""
    inline_narration: InlineNarration | None = None
    """The narration the filler writes after the spec, in the same reply (still streaming, maybe);
    `script` follows it instead of calling the narrator."""
    script_feed: ScriptFeed | None = None
    """The script while the narrator streams it: `narrate` speaks each part as it is ready."""
    background: list[asyncio.Task[None]] = field(default_factory=list)
    """Work a step started and left running (the streamed script); awaited before `done`."""
    elements_written: bool = False
    """The filler has written every element (its reply has moved on to the body)."""
    early_clips: dict[tuple[str, str], asyncio.Task[SpeechClip]] = field(default_factory=dict)
    """Clips the voice started while the filler was still writing: (normalised text, language)
    → the synthesis. `narrate` uses one when its clip has that text."""
    problems: list[str] = field(default_factory=list)
    """What `check` found wrong with the spec; `repair` tries to fix it, `publish` refuses it."""
    repaired: bool = False
    fallback_used: str | None = None
    published: bool = False
    calls: list[Completion] = field(default_factory=list)
    notes: list[str] = field(default_factory=list)
    cost_cny: float = 0.0
    started_at: float = field(default_factory=time.perf_counter)
    finished: bool = False

    def elapsed_ms(self) -> int:
        return int((time.perf_counter() - self.started_at) * 1000)

    def record(self, completion: Completion) -> None:
        """Every model call goes through here, so its cost reaches the trace and the total."""
        self.calls.append(completion)
        self.cost_cny += completion.cost_cny

    @property
    def language(self) -> Language:
        return self.route.language if self.route else self.default_language
