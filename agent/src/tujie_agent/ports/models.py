from __future__ import annotations

from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from typing import Literal, Protocol

Role = Literal["router", "filler", "vision", "narrator"]


@dataclass(frozen=True)
class Message:
    role: Literal["system", "user", "assistant"]
    content: str
    image_png_base64: str | None = None


@dataclass(frozen=True)
class Completion:
    text: str
    model: str
    tokens_in: int = 0
    tokens_out: int = 0
    ms: int = 0
    cost_cny: float = 0.0
    attempts: list[str] = field(default_factory=list)
    cache_read_tokens: int = 0
    """Of tokens_in, how many were read from the provider's prompt cache (billed ~0.1x)."""
    cache_write_tokens: int = 0
    """Of tokens_in, how many were written to the prompt cache (billed ~1.25x)."""


@dataclass(frozen=True)
class Usage:
    """Token counts of a streamed reply; an adapter yields it once, after the last text chunk."""

    tokens_in: int
    """Every input token, cached or not."""
    tokens_out: int
    cost_cny: float = 0.0
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0


StreamItem = str | Usage


class ModelClient(Protocol):
    """One model at one provider. The gateway composes several into a fallback chain."""

    @property
    def model(self) -> str: ...

    async def complete(
        self, messages: list[Message], *, json_output: bool, timeout_s: float
    ) -> Completion: ...

    def stream(self, messages: list[Message], *, timeout_s: float) -> AsyncIterator[StreamItem]:
        """Yields text chunks, then optionally one Usage."""
        ...
