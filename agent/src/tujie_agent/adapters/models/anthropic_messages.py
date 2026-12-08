"""Adapter for Anthropic's Messages API (`POST <base>/messages`), as OpenDev also serves it.

Why not only the OpenAI-compatible route: on OpenDev, Claude answers its native API about twice
as fast to the first token (1.9 s against 3.9 s, measured), and only the native API takes
`cache_control`, so the long fixed system prompt (rules, type catalogue, worked example) is
read from the prompt cache at a tenth of the input price.

Each system message becomes one system block marked `cache_control: ephemeral` (at most four
breakpoints a request): put what never changes first, what changes per request in later
messages. `usage.cache_read_input_tokens` / `cache_creation_input_tokens` show what was cached.
Plain HTTP with httpx (no SDK): it shares the provider's warm connection pool.
"""

from __future__ import annotations

import contextlib
import json
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError
from tujie_agent.ports.models import Completion, Message, StreamItem, Usage

API_VERSION = "2023-06-01"
MAX_TOKENS = 8192  # a spec is ~600 tokens; the cap only stops a runaway reply
MAX_BREAKPOINTS = 4


def wire_request(model: str, messages: list[Message], max_tokens: int) -> dict[str, Any]:
    """The Messages API body: system messages become cached system blocks, the rest turns."""
    system = [m for m in messages if m.role == "system"]
    blocks: list[dict[str, Any]] = []
    for index, message in enumerate(system):
        block: dict[str, Any] = {"type": "text", "text": message.content}
        if index < MAX_BREAKPOINTS:
            block["cache_control"] = {"type": "ephemeral"}
        blocks.append(block)
    turns: list[dict[str, Any]] = []
    for message in messages:
        if message.role == "system":
            continue
        content: list[dict[str, Any]] = []
        if message.image_png_base64 is not None:
            # The image first, then the text about it: Claude answers better so.
            content.append(
                {
                    "type": "image",
                    "source": {
                        "type": "base64",
                        "media_type": "image/png",
                        "data": message.image_png_base64,
                    },
                }
            )
        content.append({"type": "text", "text": message.content or "(empty)"})
        turns.append({"role": message.role, "content": content})
    body: dict[str, Any] = {"model": model, "max_tokens": max_tokens, "messages": turns}
    if blocks:
        body["system"] = blocks
    return body


def usage_of(raw: dict[str, Any], out: int | None = None) -> Usage:
    """Anthropic counts uncached input, cache reads and cache writes apart; Usage sums them."""
    plain = int(raw.get("input_tokens") or 0)
    read = int(raw.get("cache_read_input_tokens") or 0)
    written = int(raw.get("cache_creation_input_tokens") or 0)
    tokens_out = int(raw.get("output_tokens") or 0) if out is None else out
    return Usage(
        plain + read + written, tokens_out, cache_read_tokens=read, cache_write_tokens=written
    )


class AnthropicMessagesClient:
    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        model: str,
        http: httpx.AsyncClient | None = None,
        max_tokens: int = MAX_TOKENS,
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._model = model
        self._http = http
        self._max_tokens = max_tokens

    @property
    def model(self) -> str:
        return self._model

    def _client(
        self, timeout_s: float
    ) -> contextlib.AbstractAsyncContextManager[httpx.AsyncClient]:
        if self._http is not None:
            return contextlib.nullcontext(self._http)
        return httpx.AsyncClient(timeout=timeout_s)

    def _headers(self) -> dict[str, str]:
        return {
            "x-api-key": self._api_key,
            "anthropic-version": API_VERSION,
            "content-type": "application/json",
        }

    async def complete(
        self, messages: list[Message], *, json_output: bool, timeout_s: float
    ) -> Completion:
        # No JSON mode in this API: the prompts ask for one JSON object and the parser copes.
        payload = wire_request(self._model, messages, self._max_tokens)
        started = time.perf_counter()
        try:
            async with self._client(timeout_s) as client:
                response = await client.post(
                    f"{self._base_url}/messages",
                    headers=self._headers(),
                    json=payload,
                    timeout=timeout_s,
                )
        except httpx.TimeoutException as error:
            raise ModelTimeoutError(f"{self._model} timed out") from error
        except httpx.HTTPError as error:
            raise ModelUnavailableError(f"{self._model}: {error}") from error
        if response.status_code >= 400:
            raise ModelUnavailableError(f"{self._model}: HTTP {response.status_code}")
        body = response.json()
        text = "".join(
            block.get("text", "")
            for block in body.get("content") or []
            if block.get("type") == "text"
        )
        usage = usage_of(body.get("usage") or {})
        return Completion(
            text=text,
            model=self._model,
            tokens_in=usage.tokens_in,
            tokens_out=usage.tokens_out,
            ms=int((time.perf_counter() - started) * 1000),
            cache_read_tokens=usage.cache_read_tokens,
            cache_write_tokens=usage.cache_write_tokens,
        )

    async def stream(
        self, messages: list[Message], *, timeout_s: float
    ) -> AsyncIterator[StreamItem]:
        payload = {**wire_request(self._model, messages, self._max_tokens), "stream": True}
        start_usage: dict[str, Any] = {}
        out = 0
        try:
            async with (
                self._client(timeout_s) as client,
                client.stream(
                    "POST",
                    f"{self._base_url}/messages",
                    headers=self._headers(),
                    json=payload,
                    timeout=timeout_s,
                ) as response,
            ):
                if response.status_code >= 400:
                    raise ModelUnavailableError(f"{self._model}: HTTP {response.status_code}")
                async for line in response.aiter_lines():
                    if not line.startswith("data:"):
                        continue
                    event = json.loads(line[5:])
                    kind = event.get("type")
                    if kind == "content_block_delta":
                        delta = event.get("delta") or {}
                        if delta.get("type") == "text_delta" and delta.get("text"):
                            yield delta["text"]
                    elif kind == "message_start":
                        start_usage = (event.get("message") or {}).get("usage") or {}
                    elif kind == "message_delta":
                        out = int((event.get("usage") or {}).get("output_tokens") or out)
                    elif kind == "error":
                        detail = (event.get("error") or {}).get("type", "error")
                        raise ModelUnavailableError(f"{self._model}: stream error {detail}")
        except httpx.TimeoutException as error:
            raise ModelTimeoutError(f"{self._model} timed out while streaming") from error
        except httpx.HTTPError as error:
            raise ModelUnavailableError(f"{self._model}: {error}") from error
        if start_usage or out:
            yield usage_of(start_usage, out)
