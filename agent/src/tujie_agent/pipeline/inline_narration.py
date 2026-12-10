"""The narration the filler writes after the spec, in the same reply (`features.narration_in_fill`).

`fill` hands the spec on as soon as its part of the reply is complete; the rest of the reply (the
`narration` object) keeps streaming in the background into this object, and `script` follows
it the way it would follow its own narrator call: no second model call.
"""

from __future__ import annotations

import asyncio
import re
from collections.abc import Awaitable, Callable

NARRATION_KEY = re.compile(r'"narration"\s*:\s*')

OnText = Callable[[str], Awaitable[None]]


def split_reply(text: str) -> tuple[str, str] | None:
    """(the spec's part, the narration's part) once the `narration` key has been written, the
    spec's part closed into an object of its own; None before. The key is the reply's last
    top-level key, so its first occurrence after the body is the one."""
    body = text.find('"body"')
    match = NARRATION_KEY.search(text, body if body >= 0 else 0)
    if match is None:
        return None
    spec = text[: match.start()].rstrip().rstrip(",") + "}"
    return spec, text[match.end() :]


class InlineNarration:
    def __init__(self) -> None:
        self.text = ""
        """The narration object's text so far (`{"lesson": ..., "segments": [...]}...`)."""
        self.failed = False
        self._listeners: list[OnText] = []
        self._done = asyncio.Event()

    @property
    def finished(self) -> bool:
        return self._done.is_set()

    async def update(self, text: str) -> None:
        """The narration's text so far (whole, not a chunk); listeners get every growth."""
        if self.finished or text == self.text:
            return
        self.text = text
        for listener in list(self._listeners):
            await listener(text)

    def finish(self, *, failed: bool = False) -> None:
        self.failed = self.failed or failed
        self._done.set()

    async def follow(self, on_text: OnText) -> str:
        """Calls `on_text` with the whole text so far, then on every growth, until the reply
        ends; returns the final text. Raises nothing: a failed reply returns what arrived."""
        self._listeners.append(on_text)
        try:
            if self.text:
                await on_text(self.text)
            await self._done.wait()
            return self.text
        finally:
            self._listeners.remove(on_text)
