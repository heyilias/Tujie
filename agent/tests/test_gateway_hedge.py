"""The backup request: when the first model has written nothing after `hedge_s`, the second is
asked too, and whichever writes first is the answer."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator

import pytest

from tujie_agent.gateway.gateway import FallbackChain
from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError
from tujie_agent.ports.models import Completion, Message, StreamItem

MESSAGES = [Message(role="user", content="hi")]


class Slow:
    """Writes `text` after `wait` seconds (or fails with `error` then)."""

    def __init__(self, model: str, wait: float, text: str = "", error: Exception | None = None):
        self.model = model
        self._wait, self._text, self._error = wait, text, error
        self.calls = 0
        self.cancelled = False

    async def complete(
        self, messages: list[Message], *, json_output: bool, timeout_s: float
    ) -> Completion:
        raise NotImplementedError

    async def stream(
        self, messages: list[Message], *, timeout_s: float
    ) -> AsyncIterator[StreamItem]:
        self.calls += 1
        try:
            await asyncio.sleep(self._wait)
        except asyncio.CancelledError:
            self.cancelled = True
            raise
        if self._error is not None:
            raise self._error
        for i in range(0, len(self._text), 4):
            yield self._text[i : i + 4]
            await asyncio.sleep(0)


async def _run(chain: FallbackChain, hedge_s: float | None) -> tuple[Completion, str]:
    seen: list[str] = []

    async def on_text(chunk: str) -> None:
        seen.append(chunk)

    result = await chain.stream(MESSAGES, timeout_s=5, on_text=on_text, hedge_s=hedge_s)
    return result, "".join(seen)


async def test_a_quick_first_answer_never_asks_the_backup() -> None:
    first, second = Slow("a", 0.0, "from a"), Slow("b", 0.0, "from b")
    result, text = await _run(FallbackChain([first, second]), hedge_s=0.05)
    assert (result.model, text) == ("a", "from a")
    assert second.calls == 0


async def test_a_held_reply_loses_to_the_backup_and_is_cancelled() -> None:
    first, second = Slow("a", 0.5, "from a"), Slow("b", 0.01, "from b")
    result, text = await _run(FallbackChain([first, second]), hedge_s=0.05)
    assert (result.model, text) == ("b", "from b")  # only the winner's text reaches the drawing
    await asyncio.sleep(0)
    assert first.cancelled
    assert any("backup asked" in a for a in result.attempts)


async def test_the_first_can_still_win_after_the_backup_is_asked() -> None:
    first, second = Slow("a", 0.08, "from a"), Slow("b", 0.5, "from b")
    result, text = await _run(FallbackChain([first, second]), hedge_s=0.05)
    assert (result.model, text) == ("a", "from a")
    await asyncio.sleep(0)
    assert second.cancelled


async def test_a_first_that_fails_early_hands_over_to_the_second() -> None:
    first = Slow("a", 0.0, error=ModelUnavailableError("down"))
    second = Slow("b", 0.0, "from b")
    result, text = await _run(FallbackChain([first, second]), hedge_s=1.0)
    assert (result.model, text) == ("b", "from b")


async def test_when_both_fail_the_rest_of_the_chain_is_tried() -> None:
    first = Slow("a", 0.0, error=ModelTimeoutError("held"))
    second = Slow("b", 0.0, error=ModelUnavailableError("down"))
    third = Slow("c", 0.0, "from c")
    result, text = await _run(FallbackChain([first, second, third]), hedge_s=0.05)
    assert (result.model, text) == ("c", "from c")


async def test_without_a_hedge_the_chain_is_tried_in_order() -> None:
    first, second = Slow("a", 0.05, "from a"), Slow("b", 0.0, "from b")
    result, _ = await _run(FallbackChain([first, second]), hedge_s=None)
    assert result.model == "a" and second.calls == 0


async def test_all_failing_raises_the_last_error() -> None:
    first = Slow("a", 0.0, error=ModelTimeoutError("held"))
    second = Slow("b", 0.0, error=ModelUnavailableError("down"))
    with pytest.raises(ModelUnavailableError):
        await _run(FallbackChain([first, second]), hedge_s=0.05)
