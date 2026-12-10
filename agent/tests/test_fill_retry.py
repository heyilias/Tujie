"""A filler reply that stalls or drops before the drawing is written is asked for once more
(while the request is young): the proxy holds some replies back or cuts them, and a drawing a
little late beats the text card."""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from typing import Any

import pytest

from tests.conftest import offline_container
from tests.test_inline_narration import MERGED, _no_hook, _run
from tujie_agent.adapters.voice.fake import FakeTts
from tujie_agent.config import Settings
from tujie_agent.container import Adapters
from tujie_agent.contracts import SpecFinalEvent
from tujie_agent.pipeline.errors import ModelUnavailableError
from tujie_agent.pipeline.steps import fill
from tujie_agent.ports.models import Message, StreamItem


def _cut_first(client: Any) -> None:
    """The client's first stream sends half the drawing, then the connection drops."""
    real = client.stream
    calls = {"n": 0}

    async def stream(messages: list[Message], *, timeout_s: float) -> AsyncIterator[StreamItem]:
        calls["n"] += 1
        if calls["n"] == 1:
            client.calls.append(messages)
            yield MERGED[: len(MERGED) // 3]
            await asyncio.sleep(0)
            raise ModelUnavailableError("peer closed the connection")
        async for item in real(messages, timeout_s=timeout_s):
            yield item

    client.stream = stream


def _fills(client: Any) -> int:
    """The filler's calls (the same model also writes a fallback card's narration)."""
    return sum(1 for call in client.calls if call[0].content.startswith("# TuJie filler"))


def _final(events: list[Any]) -> SpecFinalEvent:
    return next(e for e in events if isinstance(e, SpecFinalEvent))


async def test_a_reply_cut_before_the_drawing_is_asked_for_again(fast_settings: Settings) -> None:
    settings = _no_hook(fast_settings)
    claude = settings.roles["filler"][0].model
    container, clients = offline_container(
        settings, {claude: [MERGED]}, adapters=Adapters(tts=FakeTts())
    )
    _cut_first(clients[claude])
    events, ctx = await _run(container)

    assert _fills(clients[claude]) == 2
    assert _final(events).spec.type == "flow"
    assert any("asked again" in note for note in ctx.notes)


async def test_too_late_for_another_reply_the_fallback_card_comes(
    fast_settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(fill, "RETRY_BEFORE_MS", 0)
    settings = _no_hook(fast_settings)
    claude = settings.roles["filler"][0].model
    container, clients = offline_container(
        settings, {claude: [MERGED]}, adapters=Adapters(tts=FakeTts())
    )
    _cut_first(clients[claude])
    events, ctx = await _run(container)

    assert _fills(clients[claude]) == 1
    assert _final(events).spec.type == "text_card"
    assert not any("asked again" in note for note in ctx.notes)
