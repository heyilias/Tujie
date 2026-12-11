# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, RootModel

from . import spec


class Api(RootModel[Any]):
    root: Any = Field(..., title="Api")
    """
    HTTP request and response bodies of the agent service.
    """


class ExplainAccepted(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    request_id: str
    stream_path: str
    """
    Path of the WebSocket to read events from.
    """


class HealthResponse(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    status: Literal["ok"]
    version: str
    protocol_version: int


class VoiceRequest(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    audio_base64: str
    mime_type: str


class ExplainRequest(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    screen_rect: list[int] = Field(..., max_length=4, min_length=4, title="Box")
    """
    Screen rectangle in pixels: [x1, y1, x2, y2].
    """
    crop_png_base64: str | None = None
    clipboard_text: str | None = None
    question: str | None = None
    language_override: Literal["zh", "en"] | None = None
    document_hint: str | None = None
    """
    Window title, used to group selections by document.
    """
    fresh: bool | None = False
    """
    Draw again instead of reusing a cached drawing; the new one replaces it.
    """


class FollowupRequest(BaseModel):
    """
    A follow-up on a finished explanation. Answered like /explain: returns ExplainAccepted.
    """

    model_config = ConfigDict(
        extra="forbid",
    )
    request_id: str
    """
    The explanation being followed up.
    """
    kind: Literal["example", "question", "language"]
    question: str | None = None
    language: Literal["zh", "en"] | None = None


class VoiceResult(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    text: str
    language: Literal["zh", "en"] = Field(..., title="Language")


class GlossaryResponse(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
    )
    document_id: str
    entries: list[spec.GlossaryEntry]
