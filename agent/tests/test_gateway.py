from __future__ import annotations

import asyncio
import time

import pytest

from tujie_agent.adapters.models import FakeModelClient
from tujie_agent.gateway import (
    CostingClient,
    FallbackChain,
    ModelGateway,
    ModelHealth,
    RetryingClient,
    TimeoutClient,
)
from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError
from tujie_agent.ports.models import Message

HELLO = [Message(role="user", content="hello")]
PRICES = {"cheap": (2.0, 6.0)}


async def test_retry_then_fallback_then_cost() -> None:
    flaky = FakeModelClient("primary", [ModelTimeoutError("slow"), ModelTimeoutError("slow")])
    backup = FakeModelClient("cheap", ["hi"], tokens=(1_000_000, 500_000))
    chain = FallbackChain(
        [
            CostingClient(RetryingClient(flaky, retries=1), PRICES),
            CostingClient(RetryingClient(backup, retries=1), PRICES),
        ]
    )
    gateway = ModelGateway({"router": chain}, {"router": 3})

    result = await gateway.complete("router", HELLO, json_output=False)

    assert result.text == "hi"
    assert result.model == "cheap"
    assert len(flaky.calls) == 2  # first try + one retry
    assert result.cost_cny == pytest.approx(2.0 + 3.0)
    assert result.attempts == ["primary: model_timeout", "cheap: ok"]


async def test_all_providers_down() -> None:
    chain = FallbackChain([FakeModelClient("a", [ModelUnavailableError("down")])])
    with pytest.raises(ModelUnavailableError):
        await ModelGateway({"filler": chain}, {"filler": 8}).complete(
            "filler", HELLO, json_output=True
        )


async def test_unknown_role() -> None:
    with pytest.raises(ModelUnavailableError):
        await ModelGateway({}, {}).complete("vision", HELLO, json_output=False)


class _Buffered:
    """A proxy that buffers the whole reply: the first text comes only after `delay_s`."""

    def __init__(self, model: str, delay_s: float) -> None:
        self.model = model
        self._delay_s = delay_s

    async def complete(self, messages, *, json_output, timeout_s):  # type: ignore[no-untyped-def]
        raise AssertionError("not used")

    async def stream(self, messages, *, timeout_s):  # type: ignore[no-untyped-def]
        await asyncio.sleep(self._delay_s)
        yield "late"


async def _ignore(_text: str) -> None:
    pass


async def test_a_stream_with_no_first_token_in_time_moves_to_the_next_model() -> None:
    chain = FallbackChain(
        [
            TimeoutClient(_Buffered("buffered", 5), first_token_s=0.05),
            TimeoutClient(FakeModelClient("streaming", ["hi there"]), first_token_s=0.05),
        ]
    )
    gateway = ModelGateway({"filler": chain}, {"filler": 8}, {"filler": 25})
    started = time.perf_counter()
    result = await gateway.stream("filler", HELLO, on_text=_ignore)
    assert time.perf_counter() - started < 2
    assert result.text == "hi there"
    assert result.attempts == ["buffered: model_timeout", "streaming: ok"]


async def test_the_first_token_limit_does_not_cut_a_stream_that_has_started() -> None:
    client = TimeoutClient(_Buffered("slow", 0.1), first_token_s=5)
    assert [item async for item in client.stream(HELLO, timeout_s=5)] == ["late"]
    started = TimeoutClient(FakeModelClient("fast", ["x" * 64]), first_token_s=0.05)
    assert len([item async for item in started.stream(HELLO, timeout_s=5)]) == 5  # 4 + usage


async def test_a_timeout_is_not_retried_when_retry_timeouts_is_off() -> None:
    slow = FakeModelClient("slow", [ModelTimeoutError("slow"), "never used"])
    with pytest.raises(ModelTimeoutError):
        await RetryingClient(slow, retry_timeouts=False).complete(
            HELLO, json_output=False, timeout_s=1
        )
    assert len(slow.calls) == 1
    flaky = FakeModelClient("flaky", [ModelUnavailableError("502"), "ok"])
    result = await RetryingClient(flaky, retry_timeouts=False).complete(
        HELLO, json_output=False, timeout_s=1
    )
    assert result.text == "ok"


class _Dropping:
    """A stream whose connection drops: before any text on the first `drops` calls, or after
    its first chunk when `after_text`."""

    def __init__(self, drops: int, after_text: bool = False) -> None:
        self.model = "dropping"
        self.calls = 0
        self._drops = drops
        self._after_text = after_text

    async def complete(self, messages, *, json_output, timeout_s):  # type: ignore[no-untyped-def]
        raise AssertionError("not used")

    async def stream(self, messages, *, timeout_s):  # type: ignore[no-untyped-def]
        self.calls += 1
        if self._after_text:
            yield "half"
            raise ModelUnavailableError("connection reset")
        if self.calls <= self._drops:
            raise ModelUnavailableError("SSL: UNEXPECTED_EOF")
        yield "whole"


async def test_a_stream_that_drops_before_its_first_text_is_retried_once() -> None:
    once = _Dropping(drops=1)
    retrying = RetryingClient(once, retry_timeouts=False)
    items = [item async for item in retrying.stream(HELLO, timeout_s=5)]
    assert (items, once.calls) == (["whole"], 2)
    twice = _Dropping(drops=2)
    with pytest.raises(ModelUnavailableError):
        _ = [item async for item in RetryingClient(twice).stream(HELLO, timeout_s=5)]
    assert twice.calls == 2


async def test_a_stream_that_drops_after_text_is_not_retried() -> None:
    late = _Dropping(drops=0, after_text=True)
    seen: list[object] = []
    with pytest.raises(ModelUnavailableError):
        async for item in RetryingClient(late).stream(HELLO, timeout_s=5):
            seen.append(item)
    assert (seen, late.calls) == (["half"], 1)


async def test_a_model_that_just_failed_is_skipped_by_every_chain() -> None:
    # Dec 11: Claude on OpenDev failed every request in ~2 s; each role of each request paid it.
    now = [0.0]
    health = ModelHealth(cooldown_s=120, clock=lambda: now[0])
    claude = FakeModelClient("claude", [ModelUnavailableError("502"), "back"])
    gpt = FakeModelClient("gpt", ["one", "two", "three"])
    router = FallbackChain([claude, gpt], health)
    filler = FallbackChain([claude, gpt], health)

    assert (await router.complete(HELLO, json_output=False, timeout_s=3)).text == "one"
    assert (await filler.complete(HELLO, json_output=False, timeout_s=3)).text == "two"
    assert len(claude.calls) == 1  # skipped by the second chain

    now[0] = 121.0  # cooled down: tried again first
    assert (await router.complete(HELLO, json_output=False, timeout_s=3)).text == "back"


async def test_when_every_model_failed_the_chain_still_tries_them() -> None:
    health = ModelHealth(cooldown_s=120, clock=lambda: 0.0)
    only = FakeModelClient("only", [ModelUnavailableError("502"), "ok"])
    chain = FallbackChain([only], health)
    with pytest.raises(ModelUnavailableError):
        await chain.complete(HELLO, json_output=False, timeout_s=3)
    assert (await chain.complete(HELLO, json_output=False, timeout_s=3)).text == "ok"


async def test_a_cooling_model_is_still_the_last_resort() -> None:
    # Dec 11 eval: GPT-4.1 timed out once; skipped outright, the next request ran out of models.
    health = ModelHealth(cooldown_s=120, clock=lambda: 0.0)
    gpt = FakeModelClient("gpt", ["fine"])
    gemini = FakeModelClient("gemini", [ModelUnavailableError("503")])
    chain = FallbackChain([gpt, gemini], health)
    health.failed("gpt")  # cooling: tried after gemini, not dropped
    result = await chain.complete(HELLO, json_output=False, timeout_s=3)
    assert result.text == "fine"
    assert result.attempts == ["gemini: model_unavailable", "gpt: ok"]
