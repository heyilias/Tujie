# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, RootModel

from . import common
from . import source as source_1
from . import spec as spec_1


class RoutedEvent(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    event: Literal["routed"]
    request_id: str
    protocol_version: Literal[1]
    visual_type: Literal[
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
    ] = Field(..., title="VisualTypeName")
    language: Literal["zh", "en"] = Field(..., title="Language")


class SpecPartialEvent(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    event: Literal["spec_partial"]
    request_id: str
    spec: dict[str, Any]
    """
    The spec as parsed so far; may be incomplete.
    """


class Lesson(BaseModel):
    """
    The explanation's opening: the one-sentence intuition, then one concrete analogy, both in the spec's language and grounded in the selection's meaning.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    hook: str
    """
    The core idea in one plain sentence (at most about 16 words, or 30 Chinese characters).
    """
    analogy: str | None = None
    """
    One everyday comparison that makes the idea click (at most about 20 words). Empty when no honest analogy fits.
    """


class Motion(BaseModel):
    """
    The one visual action that plays while a segment is spoken. The app animates it on the voice clock; the model only picks the action and its targets.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    action: Literal[
        "show", "focus", "flow", "callout", "transform", "compare", "count", "trace"
    ]
    """
    show: draw the targets in. focus: dim the rest, glow the targets. flow: a pulse travels from targets[0] to targets[1] along their edge. callout: a label slides out from targets[0]. transform: targets[0] morphs into targets[1]. compare: the targets slide side by side, `label` names the difference. count: targets[0]'s number counts up. trace: a chart line or figure part draws itself and its key point pulses.
    """
    targets: list[common.ElementId] = Field(..., max_length=3, min_length=1)
    label: str | None = None
    """
    Short text the action shows (a callout's words, a compare's difference): at most about 6 words, or 12 Chinese characters.
    """


class Box(RootModel[list[int]]):
    root: list[int] = Field(..., max_length=4, min_length=4)


class GroundedWord(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    text: str
    box: list[int] = Field(..., max_length=4, min_length=4)


class WordMark(BaseModel):
    """
    When one spoken word starts in an audio clip, and where it is in the clip's text.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    ms: int = Field(..., ge=0)
    """
    Start of the word in the clip, in milliseconds.
    """
    start: int = Field(..., ge=0)
    """
    First character of the word in the spoken text (the segment's read or say).
    """
    end: int = Field(..., ge=0)
    """
    One past its last character.
    """
    words: list[int] | None = []
    """
    For a read clip: the indexes of the segment's on-screen words this spoken word covers.
    """


class ScriptSegment(BaseModel):
    """
    What TuJie says and writes for one element: it reads the element's source words aloud (lighting them up on screen), explains them, and writes a short note on the glass beside them.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    element_id: str = Field(..., pattern="^e[0-9]+$", title="ElementId")
    read: str
    """
    The element's source text, read aloud first: its anchor's words as they are on screen. Empty for an added element.
    """
    read_language: Literal["zh", "en"] | None = Field(None, title="Language")
    """
    Language of `read` (the source's), which may differ from the explanation's.
    """
    say: str
    """
    The spoken explanation that follows, in the spec's language: one or two short sentences.
    """
    note: str
    """
    The short note written on the glass beside the words (at most about 10 words, or 16 Chinese characters).
    """
    words: list[GroundedWord] | None = Field([], validate_default=True)
    """
    The screen words of `read`, in reading order, when the selection was OCR'd.
    """
    motion: Motion | None = None
    """
    The visual action played while `say` is spoken. Absent: the element is simply drawn in (show).
    """


class AudioEvent(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    event: Literal["audio"]
    request_id: str
    element_id: str = Field(..., pattern="^e[0-9]+$", title="ElementId")
    url: str
    duration_ms: int = Field(..., ge=0)
    part: Literal["read", "say"] | None = None
    """
    With a script: whether this clip reads the source words aloud or explains them.
    """
    marks: list[WordMark] | None = Field([], validate_default=True)
    """
    Word start times, when the voice reports them (Windows voices do).
    """
    text: str | None = ""
    """
    The words spoken in this clip (the segment's read or say), for the captions; word marks point into it.
    """


class TraceEvent(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    event: Literal["trace"]
    request_id: str
    step: str
    model: str | None = None
    ms: int = Field(..., ge=0)
    tokens_in: int | None = Field(0, ge=0)
    tokens_out: int | None = Field(0, ge=0)
    cost_cny: float | None = Field(0, ge=0.0)
    note: str | None = None


class Timings(BaseModel):
    """
    Milliseconds from the start of the request to each milestone; null when it was not reached (a cache hit sends no spec_partial, a silent run no audio).
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    routed_ms: int | None = Field(None, ge=0)
    """
    The routed event.
    """
    hook_ms: int | None = Field(None, ge=0)
    """
    The first hook event (its text).
    """
    first_partial_ms: int | None = Field(None, ge=0)
    """
    The first spec_partial event.
    """
    spec_final_ms: int | None = Field(None, ge=0)
    """
    The spec_final event.
    """
    first_script_ms: int | None = Field(None, ge=0)
    """
    The first script event in which an element's explanation (say) is written.
    """
    first_audio_ms: int | None = Field(None, ge=0)
    """
    The first audio event.
    """
    done_ms: int | None = Field(None, ge=0)
    """
    The done event.
    """


class ErrorEvent(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    event: Literal["error"]
    request_id: str
    code: str
    message: str
    fallback: str | None = None


class ScriptEvent(BaseModel):
    """
    The narration script, in drawing order. Sent right after spec_final with each element's source words to read (say and note still empty), then again, whole, each time the narrator finishes an element: each script event replaces the previous one. Audio for it follows in `audio` events, in playing order; an element's say clip always comes after a script event in which its say is written.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    event: Literal["script"]
    request_id: str
    language: Literal["zh", "en"] = Field(..., title="Language")
    segments: list[ScriptSegment]
    lesson: Lesson | None = None
    """
    The intuition the whole explanation builds toward: shown and said before the first beat. Absent until the narrator has written it.
    """


class HookEvent(BaseModel):
    """
    The explanation's first sentence, written by a small fast call as soon as the selection is read, long before the drawing: shown at once in the card, then spoken. Sent once with its text, then again with its audio (url, duration and word marks) when it is spoken. The narrator's lesson keeps this hook.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    event: Literal["hook"]
    request_id: str
    language: Literal["zh", "en"] = Field(..., title="Language")
    text: str
    """
    One plain sentence (at most about 16 words, or 30 Chinese characters).
    """
    url: str | None = None
    """
    The spoken hook's audio; null until it is spoken.
    """
    duration_ms: int | None = Field(0, ge=0)
    marks: list[WordMark] | None = Field([], validate_default=True)
    """
    Word start times in the spoken hook (positions in `text`).
    """


class GroundingResult(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    element_id: str = Field(..., pattern="^e[0-9]+$", title="ElementId")
    ok: bool
    char_range: list[int] | None = Field(None, max_length=2, min_length=2)
    boxes: list[Box] | None = Field([], validate_default=True)
    """
    Screen boxes of the anchored text, one per line it spans (pixels of the screen it was captured on).
    """
    words: list[GroundedWord] | None = Field([], validate_default=True)
    """
    The source words the anchor covers, each with its screen box, in reading order. Filled for OCR'd selections whose OCR gives word boxes; narration lights them up one by one.
    """
    reason: str | None = None


class DoneEvent(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    event: Literal["done"]
    request_id: str
    total_ms: int = Field(..., ge=0)
    total_cost_cny: float = Field(..., ge=0.0)
    timings: Timings | None = None
    """
    When the request's milestones were reached. Optional, for the trace panel and benchmarks: never needed to show the answer.
    """


class SpecFinalEvent(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    event: Literal["spec_final"]
    request_id: str
    spec: spec_1.Spec
    grounding: list[GroundingResult]
    source: source_1.Source | None = None
    """
    The Source, so renderers can draw table cells and code lines and highlight quotes.
    """


class StreamEvent(
    RootModel[
        RoutedEvent
        | SpecPartialEvent
        | SpecFinalEvent
        | HookEvent
        | ScriptEvent
        | AudioEvent
        | TraceEvent
        | DoneEvent
        | ErrorEvent
    ]
):
    root: (
        RoutedEvent
        | SpecPartialEvent
        | SpecFinalEvent
        | HookEvent
        | ScriptEvent
        | AudioEvent
        | TraceEvent
        | DoneEvent
        | ErrorEvent
    ) = Field(..., title="StreamEvent")
    """
    Events sent from the agent to the app over WS /stream/{request_id}. The `event` field tells them apart.
    """
