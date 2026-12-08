from __future__ import annotations

import asyncio
import time
from collections.abc import AsyncIterator, Mapping
from dataclasses import replace

from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError
from tujie_agent.ports.models import Completion, Message, ModelClient, StreamItem, Usage

# model id → (CNY per million input tokens, CNY per million output tokens)
PriceTable = Mapping[str, tuple[float, float]]


class TimeoutClient:
    """Turns a slow call into ModelTimeoutError."""

    def __init__(self, inner: ModelClient) -> None:
        self._inner = inner

    @property
    def model(self) -> str:
        return self._inner.model

    async def complete(
        self, messages: list[Message], *, json_output: bool, timeout_s: float
    ) -> Completion:
        try:
            return await asyncio.wait_for(
                self._inner.complete(messages, json_output=json_output, timeout_s=timeout_s),
                timeout=timeout_s,
            )
        except TimeoutError as error:
            raise ModelTimeoutError(f"{self.model} took longer than {timeout_s}s") from error

    async def stream(
        self, messages: list[Message], *, timeout_s: float
    ) -> AsyncIterator[StreamItem]:
        """The whole stream, not each chunk, must finish within `timeout_s`."""
        deadline = time.perf_counter() + timeout_s
        items = aiter(self._inner.stream(messages, timeout_s=timeout_s))
        while True:
            remaining = deadline - time.perf_counter()
            try:
                item = await asyncio.wait_for(anext(items), timeout=max(remaining, 0.001))
            except StopAsyncIteration:
                return
            except TimeoutError as error:
                raise ModelTimeoutError(
                    f"{self.model} streamed longer than {timeout_s}s"
                ) from error
            yield item


class RetryingClient:
    """Retries a failed call `retries` more times before giving up."""

    def __init__(self, inner: ModelClient, retries: int = 1) -> None:
        self._inner = inner
        self._retries = retries

    @property
    def model(self) -> str:
        return self._inner.model

    async def complete(
        self, messages: list[Message], *, json_output: bool, timeout_s: float
    ) -> Completion:
        last: Exception | None = None
        for _ in range(self._retries + 1):
            try:
                return await self._inner.complete(
                    messages, json_output=json_output, timeout_s=timeout_s
                )
            except (ModelTimeoutError, ModelUnavailableError) as error:
                last = error
        assert last is not None
        raise last

    def stream(self, messages: list[Message], *, timeout_s: float) -> AsyncIterator[StreamItem]:
        # A stream is not retried here: the fallback chain moves on if it fails before any text.
        return self._inner.stream(messages, timeout_s=timeout_s)


class CostingClient:
    """Fills in `cost_cny` from the token counts and the price table in config.yaml."""

    def __init__(self, inner: ModelClient, prices: PriceTable) -> None:
        self._inner = inner
        self._prices = prices

    @property
    def model(self) -> str:
        return self._inner.model

    def cost(self, tokens_in: int, tokens_out: int) -> float:
        price_in, price_out = self._prices.get(self.model, (0.0, 0.0))
        return (tokens_in * price_in + tokens_out * price_out) / 1_000_000

    async def complete(
        self, messages: list[Message], *, json_output: bool, timeout_s: float
    ) -> Completion:
        result = await self._inner.complete(messages, json_output=json_output, timeout_s=timeout_s)
        return replace(result, cost_cny=round(self.cost(result.tokens_in, result.tokens_out), 6))

    async def stream(
        self, messages: list[Message], *, timeout_s: float
    ) -> AsyncIterator[StreamItem]:
        async for item in self._inner.stream(messages, timeout_s=timeout_s):
            if isinstance(item, Usage):
                cost = round(self.cost(item.tokens_in, item.tokens_out), 6)
                item = replace(item, cost_cny=cost)
            yield item
