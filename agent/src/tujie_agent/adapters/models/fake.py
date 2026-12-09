"""A scripted model for tests and offline development. Satisfies the ModelClient port."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Sequence

from tujie_agent.pipeline.errors import TuJieError
from tujie_agent.ports.models import Completion, Message, StreamItem, Usage


class FakeModelClient:
    def __init__(
        self, model: str, replies: Sequence[str | TuJieError], tokens: tuple[int, int] = (100, 20)
    ) -> None:
        self._model = model
        self._replies = list(replies)
        self._tokens = tokens
        self.calls: list[list[Message]] = []

    @property
    def model(self) -> str:
        return self._model

    def _next(self) -> str:
        if not self._replies:
            raise AssertionError(f"FakeModelClient({self._model}) ran out of replies")
        reply = self._replies.pop(0)
        if isinstance(reply, TuJieError):
            raise reply
        return reply

    async def complete(
        self, messages: list[Message], *, json_output: bool, timeout_s: float
    ) -> Completion:
        self.calls.append(messages)
        text = self._next()
        return Completion(
            text=text, model=self._model, tokens_in=self._tokens[0], tokens_out=self._tokens[1]
        )

    async def stream(
        self, messages: list[Message], *, timeout_s: float
    ) -> AsyncIterator[StreamItem]:
        self.calls.append(messages)
        text = self._next()
        for start in range(0, len(text), 16):
            yield text[start : start + 16]
            await asyncio.sleep(0)  # like a network stream, let other work run between chunks
        yield Usage(*self._tokens)
