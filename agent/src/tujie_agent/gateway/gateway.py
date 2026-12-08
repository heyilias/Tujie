from __future__ import annotations

import time
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping, Sequence

from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError, TuJieError
from tujie_agent.ports.models import Completion, Message, ModelClient, Role, StreamItem, Usage

OnText = Callable[[str], Awaitable[None]]


def estimate_tokens(text: str) -> int:
    """Rough count for providers that send no usage on streams: ~1 token per CJK character,
    ~4 characters per token otherwise."""
    cjk = sum(1 for ch in text if "一" <= ch <= "鿿")
    return cjk + (len(text) - cjk + 3) // 4


class FallbackChain:
    """Tries each client in order until one succeeds."""

    def __init__(self, clients: Sequence[ModelClient]) -> None:
        if not clients:
            raise ValueError("a fallback chain needs at least one client")
        self._clients = list(clients)

    @property
    def models(self) -> list[str]:
        return [client.model for client in self._clients]

    async def complete(
        self, messages: list[Message], *, json_output: bool, timeout_s: float
    ) -> Completion:
        attempts: list[str] = []
        last: TuJieError | None = None
        for client in self._clients:
            try:
                result = await client.complete(
                    messages, json_output=json_output, timeout_s=timeout_s
                )
            except (ModelTimeoutError, ModelUnavailableError) as error:
                attempts.append(f"{client.model}: {error.code}")
                last = error
                continue
            return Completion(
                text=result.text,
                model=result.model,
                tokens_in=result.tokens_in,
                tokens_out=result.tokens_out,
                ms=result.ms,
                cost_cny=result.cost_cny,
                attempts=[*attempts, f"{client.model}: ok"],
            )
        assert last is not None
        raise last

    async def stream(
        self, messages: list[Message], *, timeout_s: float, on_text: OnText
    ) -> Completion:
        """Streams from the first client that starts answering. A client that fails before its
        first chunk is skipped; one that fails mid-answer fails the call (text was already used).
        """
        attempts: list[str] = []
        last: TuJieError | None = None
        for client in self._clients:
            started = time.perf_counter()
            chunks: list[str] = []
            usage: Usage | None = None
            try:
                items: AsyncIterator[StreamItem] = client.stream(messages, timeout_s=timeout_s)
                async for item in items:
                    if isinstance(item, Usage):
                        usage = item
                    else:
                        chunks.append(item)
                        await on_text(item)
            except (ModelTimeoutError, ModelUnavailableError) as error:
                attempts.append(f"{client.model}: {error.code}")
                last = error
                if chunks:
                    raise
                continue
            text = "".join(chunks)
            if usage is None:
                prompt = "".join(m.content for m in messages)
                usage = Usage(estimate_tokens(prompt), estimate_tokens(text))
                attempts.append("tokens estimated")
            return Completion(
                text=text,
                model=client.model,
                tokens_in=usage.tokens_in,
                tokens_out=usage.tokens_out,
                ms=int((time.perf_counter() - started) * 1000),
                cost_cny=usage.cost_cny,
                attempts=[*attempts, f"{client.model}: ok"],
            )
        assert last is not None
        raise last


class ModelGateway:
    """What the pipeline calls: `complete(role, ...)`. Which models serve a role is config."""

    def __init__(
        self,
        chains: Mapping[Role, FallbackChain],
        timeouts_s: Mapping[Role, float],
        stream_timeouts_s: Mapping[Role, float] | None = None,
    ) -> None:
        self._chains = dict(chains)
        self._timeouts = dict(timeouts_s)
        self._stream_timeouts = dict(stream_timeouts_s or {})

    def models_for(self, role: Role) -> list[str]:
        return self._chains[role].models

    def has(self, role: Role) -> bool:
        return role in self._chains

    def _chain(self, role: Role) -> FallbackChain:
        chain = self._chains.get(role)
        if chain is None:
            raise ModelUnavailableError(f"no models configured for role '{role}'")
        return chain

    async def complete(
        self, role: Role, messages: list[Message], *, json_output: bool
    ) -> Completion:
        return await self._chain(role).complete(
            messages, json_output=json_output, timeout_s=self._timeouts[role]
        )

    async def stream(self, role: Role, messages: list[Message], *, on_text: OnText) -> Completion:
        """Streams the reply to `on_text` chunk by chunk; returns the whole reply with its cost.

        A stream gets the role's stream timeout if one is set (a streamed answer is judged by
        when it finishes, not by when it starts), else the role's normal timeout.
        """
        timeout = self._stream_timeouts.get(role, self._timeouts[role])
        return await self._chain(role).stream(messages, timeout_s=timeout, on_text=on_text)
