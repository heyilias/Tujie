from __future__ import annotations

import asyncio
import time
from collections.abc import AsyncIterator, Mapping
from dataclasses import replace

from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError
from tujie_agent.ports.models import Completion, Message, ModelClient, StreamItem, Usage

# model id → (CNY per million input tokens, CNY per million output tokens)
PriceTable = Mapping[str, tuple[float, float]]
CACHE_READ_RATE = 0.1
CACHE_WRITE_RATE = 1.25


class TimeoutClient:
    """Turns a slow call into ModelTimeoutError.

    `first_token_s`: a stream that sends no text for this long fails at once, so the fallback
    chain moves on (a proxy that buffers a whole reply sends its first token only at the end).
    """

    def __init__(self, inner: ModelClient, first_token_s: float | None = None) -> None:
        self._inner = inner
        self._first_token_s = first_token_s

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
        started = time.perf_counter()
        deadline = started + timeout_s
        first_deadline = started + (self._first_token_s or timeout_s)
        texted = False
        items = aiter(self._inner.stream(messages, timeout_s=timeout_s))
        while True:
            limit = deadline if texted else min(deadline, first_deadline)
            try:
                item = await asyncio.wait_for(
                    anext(items), timeout=max(limit - time.perf_counter(), 0.001)
                )
            except StopAsyncIteration:
                return
            except TimeoutError as error:
                if not texted and limit < deadline:
                    raise ModelTimeoutError(
                        f"{self.model} sent no text within {self._first_token_s}s"
                    ) from error
                raise ModelTimeoutError(
                    f"{self.model} streamed longer than {timeout_s}s"
                ) from error
            texted = texted or isinstance(item, str)
            yield item


class RetryingClient:
    """Retries a failed call `retries` more times before giving up.

    With `retry_timeouts=False` only an unavailable model is retried: a model that just timed
    out is likely to be slow again, and the next one in the chain is a faster bet.
    """

    def __init__(self, inner: ModelClient, retries: int = 1, retry_timeouts: bool = True) -> None:
        self._inner = inner
        self._retries = retries
        self._retry_timeouts = retry_timeouts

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
            except ModelTimeoutError as error:
                if not self._retry_timeouts:
                    raise
                last = error
            except ModelUnavailableError as error:
                last = error
        assert last is not None
        raise last

    async def stream(
        self, messages: list[Message], *, timeout_s: float
    ) -> AsyncIterator[StreamItem]:
        """A stream that fails before its first text is retried like a call (a dropped TLS
        connection is the common case). Once text has been sent it is never retried: the
        caller has already shown it."""
        for attempt in range(self._retries + 1):
            started = False
            try:
                async for item in self._inner.stream(messages, timeout_s=timeout_s):
                    started = started or isinstance(item, str)
                    yield item
                return
            except ModelTimeoutError:
                if started or not self._retry_timeouts or attempt == self._retries:
                    raise
            except ModelUnavailableError:
                if started or attempt == self._retries:
                    raise


class CostingClient:
    """Fills in `cost_cny` from the token counts and the price table in config.yaml."""

    def __init__(self, inner: ModelClient, prices: PriceTable) -> None:
        self._inner = inner
        self._prices = prices

    @property
    def model(self) -> str:
        return self._inner.model

    def cost(self, tokens_in: int, tokens_out: int, read: int = 0, written: int = 0) -> float:
        """`read` and `written` are the input tokens served from / written to the prompt cache
        (Anthropic's rates: 0.1x and 1.25x the input price)."""
        price_in, price_out = self._prices.get(self.model, (0.0, 0.0))
        plain = max(tokens_in - read - written, 0)
        cost_in = (plain + CACHE_READ_RATE * read + CACHE_WRITE_RATE * written) * price_in
        return (cost_in + tokens_out * price_out) / 1_000_000

    async def complete(
        self, messages: list[Message], *, json_output: bool, timeout_s: float
    ) -> Completion:
        result = await self._inner.complete(messages, json_output=json_output, timeout_s=timeout_s)
        cost = self.cost(
            result.tokens_in, result.tokens_out, result.cache_read_tokens, result.cache_write_tokens
        )
        return replace(result, cost_cny=round(cost, 6))

    async def stream(
        self, messages: list[Message], *, timeout_s: float
    ) -> AsyncIterator[StreamItem]:
        async for item in self._inner.stream(messages, timeout_s=timeout_s):
            if isinstance(item, Usage):
                cost = round(
                    self.cost(
                        item.tokens_in,
                        item.tokens_out,
                        item.cache_read_tokens,
                        item.cache_write_tokens,
                    ),
                    6,
                )
                item = replace(item, cost_cny=cost)
            yield item
