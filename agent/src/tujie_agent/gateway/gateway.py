from __future__ import annotations

import asyncio
import time
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping, Sequence
from dataclasses import replace

from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError, TuJieError
from tujie_agent.ports.models import Completion, Message, ModelClient, Role, StreamItem, Usage

OnText = Callable[[str], Awaitable[None]]


def estimate_tokens(text: str) -> int:
    """Rough count for providers that send no usage on streams: ~1 token per CJK character,
    ~4 characters per token otherwise."""
    cjk = sum(1 for ch in text if "一" <= ch <= "鿿")
    return cjk + (len(text) - cjk + 3) // 4


class ModelHealth:
    """Models that just failed, skipped by every chain for `cooldown_s`.

    Without it, a model that is down is tried first by every role of every request, and each
    try costs its failure time (Dec 11: OpenDev's Claude answered 502 in ~2 s, 4-8 s a request).
    A cooling model is tried last, not never."""

    def __init__(
        self, cooldown_s: float = 120.0, clock: Callable[[], float] = time.monotonic
    ) -> None:
        self._cooldown_s = cooldown_s
        self._clock = clock
        self._down_until: dict[str, float] = {}

    def failed(self, model: str) -> None:
        self._down_until[model] = self._clock() + self._cooldown_s

    def succeeded(self, model: str) -> None:
        self._down_until.pop(model, None)

    def live(self, clients: Sequence[ModelClient]) -> list[ModelClient]:
        """The chain's order with the models that just failed moved last: still a last resort
        (Dec 11 eval: GPT-4.1 timed out once, was skipped, and the next request ran out of
        models while it was fine)."""
        now = self._clock()
        up = [c for c in clients if self._down_until.get(c.model, 0.0) <= now]
        return up + [c for c in clients if c not in up]


class FallbackChain:
    """Tries each client in order until one succeeds, skipping those that just failed."""

    def __init__(self, clients: Sequence[ModelClient], health: ModelHealth | None = None) -> None:
        if not clients:
            raise ValueError("a fallback chain needs at least one client")
        self._clients = list(clients)
        self._health = health or ModelHealth(cooldown_s=0.0)

    @property
    def models(self) -> list[str]:
        return [client.model for client in self._clients]

    async def complete(
        self, messages: list[Message], *, json_output: bool, timeout_s: float
    ) -> Completion:
        attempts: list[str] = []
        last: TuJieError | None = None
        for client in self._health.live(self._clients):
            try:
                result = await client.complete(
                    messages, json_output=json_output, timeout_s=timeout_s
                )
            except (ModelTimeoutError, ModelUnavailableError) as error:
                attempts.append(f"{client.model}: {error.code}")
                self._health.failed(client.model)
                last = error
                continue
            self._health.succeeded(client.model)
            return replace(result, attempts=[*attempts, f"{client.model}: ok"])
        assert last is not None
        raise last

    async def stream(
        self,
        messages: list[Message],
        *,
        timeout_s: float,
        on_text: OnText,
        hedge_s: float | None = None,
    ) -> Completion:
        """Streams from the first client that starts answering. A client that fails before its
        first chunk is skipped; one that fails mid-answer fails the call (text was already used).

        `hedge_s`: when the first client has sent no text this long, the second is asked too
        (a backup request), and whichever writes first is the answer; the other is cancelled.
        A proxy that holds a reply back then costs seconds, not the whole first-token limit.
        """
        attempts: list[str] = []
        last: TuJieError | None = None
        clients = self._health.live(self._clients)
        if hedge_s is not None and len(clients) >= 2:
            first, second, clients = clients[0], clients[1], clients[2:]
            try:
                return await self._race(
                    first, second, messages, timeout_s, on_text, hedge_s, attempts, self._health
                )
            except _BothFailed as both:
                last = both.error
        for client in clients:
            try:
                return await _one(
                    client, messages, timeout_s, on_text, attempts, None, self._health
                )
            except _NoText as failed:
                last = failed.error
                continue
        assert last is not None
        raise last

    @staticmethod
    async def _race(
        first: ModelClient,
        second: ModelClient,
        messages: list[Message],
        timeout_s: float,
        on_text: OnText,
        hedge_s: float,
        attempts: list[str],
        health: ModelHealth,
    ) -> Completion:
        claimed: list[ModelClient] = []
        tasks: dict[asyncio.Task[Completion], ModelClient] = {}

        def claim(client: ModelClient) -> bool:
            """The first client to write is the answer: the other is cancelled."""
            if not claimed:
                claimed.append(client)
                for task, owner in tasks.items():
                    if owner is not client:
                        task.cancel()
            return claimed[0] is client

        def start(client: ModelClient) -> None:
            task = asyncio.create_task(
                _one(client, messages, timeout_s, on_text, attempts, claim, health)
            )
            tasks[task] = client

        start(first)
        pending: set[asyncio.Task[Completion]] = set(tasks)
        done, pending = await asyncio.wait(pending, timeout=hedge_s)
        if not done and not claimed:
            attempts.append(f"{first.model}: no text in {hedge_s:g} s, backup asked")
            start(second)
            pending = set(tasks)
        elif done and not claimed:
            start(second)  # the first failed before writing: the second alone
            pending = {t for t in tasks if t not in done}
        last: TuJieError | None = None
        try:
            while True:
                for task in done:
                    if task.cancelled():
                        continue
                    error = task.exception()
                    if error is None:
                        return task.result()
                    if isinstance(error, _NoText):
                        last = error.error
                        continue
                    raise error  # failed mid-answer, or a bug
                if not pending:
                    break
                done, pending = await asyncio.wait(pending, return_when=asyncio.FIRST_COMPLETED)
        finally:
            for task in tasks:
                task.cancel()
        assert last is not None
        raise _BothFailed(last)


class _NoText(Exception):
    """A client failed before it wrote anything: the chain may try another."""

    def __init__(self, error: TuJieError) -> None:
        super().__init__(str(error))
        self.error = error


class _BothFailed(Exception):
    def __init__(self, error: TuJieError) -> None:
        super().__init__(str(error))
        self.error = error


async def _one(
    client: ModelClient,
    messages: list[Message],
    timeout_s: float,
    on_text: OnText,
    attempts: list[str],
    claim: Callable[[ModelClient], bool] | None,
    health: ModelHealth,
) -> Completion:
    """One client's stream, its text passed on (once it has `claim`ed the answer, in a race)."""
    started = time.perf_counter()
    chunks: list[str] = []
    usage: Usage | None = None
    try:
        items: AsyncIterator[StreamItem] = client.stream(messages, timeout_s=timeout_s)
        async for item in items:
            if isinstance(item, Usage):
                usage = item
                continue
            if not chunks and claim is not None and not claim(client):
                raise asyncio.CancelledError  # the other client is the answer
            chunks.append(item)
            await on_text(item)
    except (ModelTimeoutError, ModelUnavailableError) as error:
        attempts.append(f"{client.model}: {error.code}")
        if chunks:
            raise  # cut mid-answer: not a sign the model is down
        health.failed(client.model)
        raise _NoText(error) from error
    health.succeeded(client.model)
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
        cache_read_tokens=usage.cache_read_tokens,
        cache_write_tokens=usage.cache_write_tokens,
    )


class ModelGateway:
    """What the pipeline calls: `complete(role, ...)`. Which models serve a role is config."""

    def __init__(
        self,
        chains: Mapping[Role, FallbackChain],
        timeouts_s: Mapping[Role, float],
        stream_timeouts_s: Mapping[Role, float] | None = None,
        hedge_after_s: Mapping[Role, float] | None = None,
    ) -> None:
        self._chains = dict(chains)
        self._timeouts = dict(timeouts_s)
        self._stream_timeouts = dict(stream_timeouts_s or {})
        self._hedge = dict(hedge_after_s or {})

    def replace(
        self,
        chains: Mapping[Role, FallbackChain],
        timeouts_s: Mapping[Role, float],
        stream_timeouts_s: Mapping[Role, float] | None = None,
        hedge_after_s: Mapping[Role, float] | None = None,
    ) -> None:
        """Swaps the models (the user chose their own key or a local model in Settings). A role
        left out is unavailable: e.g. no `vision` for a text-only local model."""
        self._chains = dict(chains)
        self._timeouts = dict(timeouts_s)
        self._stream_timeouts = dict(stream_timeouts_s or {})
        self._hedge = dict(hedge_after_s or {})

    def snapshot(
        self,
    ) -> tuple[dict[Role, FallbackChain], dict[Role, float], dict[Role, float], dict[Role, float]]:
        """The current models and time limits, to put back later with `replace`."""
        return (
            dict(self._chains),
            dict(self._timeouts),
            dict(self._stream_timeouts),
            dict(self._hedge),
        )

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
        return await self._chain(role).stream(
            messages, timeout_s=timeout, on_text=on_text, hedge_s=self._hedge.get(role)
        )
