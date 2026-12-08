"""The ONE place that decides how each failure is handled.

Steps raise typed errors and never choose fallbacks themselves, so changing how a failure is
handled is a change to this table only.
"""

from __future__ import annotations

from dataclasses import dataclass

from tujie_agent.pipeline.errors import (
    ModelTimeoutError,
    ModelUnavailableError,
    OcrEmptyError,
    SpecInvalidError,
    TuJieError,
    UngroundedError,
    UnsupportedContentError,
)


@dataclass(frozen=True)
class Decision:
    fallback: str | None
    user_message: str


_POLICY: dict[type[TuJieError], Decision] = {
    OcrEmptyError: Decision(None, "No text found. Try selecting a larger or clearer area."),
    UnsupportedContentError: Decision(
        None, "This figure has no text to read, and no model that can see images is available."
    ),
    ModelTimeoutError: Decision("text_card", "The model took too long; showing a short summary."),
    ModelUnavailableError: Decision(
        "text_card", "The AI service can't be reached; showing the key points of the text."
    ),
    SpecInvalidError: Decision(
        "text_card", "The drawing didn't come out right; showing a summary."
    ),
    UngroundedError: Decision(
        "text_card", "Parts of the answer weren't in the text; showing a summary."
    ),
}

_DEFAULT = Decision(None, "Something went wrong. Please try again.")


def decide(error: Exception) -> Decision:
    for error_type in type(error).__mro__:
        decision = _POLICY.get(error_type)
        if decision is not None:
            return decision
    return _DEFAULT
