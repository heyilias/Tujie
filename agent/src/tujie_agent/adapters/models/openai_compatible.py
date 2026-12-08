"""Adapter for any OpenAI-compatible chat endpoint (Bailian compatible mode, OpenDev, ...)."""

from __future__ import annotations

import contextlib
import json
import time
from collections.abc import AsyncIterator
from typing import Any

import httpx

from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError
from tujie_agent.ports.models import Completion, Message, StreamItem, Usage


def _to_wire(message: Message) -> dict[str, Any]:
    if message.image_png_base64 is None:
        return {"role": message.role, "content": message.content}
    # The image first, then the text about it: vision models (Claude included) answer better so.
    return {
        "role": message.role,
        "content": [
            {
                "type": "image_url",
                "image_url": {"url": f"data:image/png;base64,{message.image_png_base64}"},
            },
            {"type": "text", "text": message.content},
        ],
    }


class OpenAICompatibleClient:
    """`http`: a client shared by every model of the provider, so calls reuse one warm
    connection (no new DNS + TCP + TLS per call). Without it each call opens its own."""

    def __init__(
        self, *, base_url: str, api_key: str, model: str, http: httpx.AsyncClient | None = None
    ) -> None:
        self._base_url = base_url.rstrip("/")
        self._api_key = api_key
        self._model = model
        self._http = http

    def _client(
        self, timeout_s: float
    ) -> contextlib.AbstractAsyncContextManager[httpx.AsyncClient]:
        if self._http is not None:
            return contextlib.nullcontext(self._http)
        return httpx.AsyncClient(timeout=timeout_s)

    @property
    def model(self) -> str:
        return self._model

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self._api_key}", "Content-Type": "application/json"}

    async def complete(
        self, messages: list[Message], *, json_output: bool, timeout_s: float
    ) -> Completion:
        payload: dict[str, Any] = {
            "model": self._model,
            "messages": [_to_wire(m) for m in messages],
        }
        if json_output:
            payload["response_format"] = {"type": "json_object"}
        started = time.perf_counter()
        try:
            async with self._client(timeout_s) as client:
                response = await client.post(
                    f"{self._base_url}/chat/completions",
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
        usage = body.get("usage") or {}
        return Completion(
            text=body["choices"][0]["message"]["content"] or "",
            model=self._model,
            tokens_in=int(usage.get("prompt_tokens", 0)),
            tokens_out=int(usage.get("completion_tokens", 0)),
            ms=int((time.perf_counter() - started) * 1000),
        )

    async def stream(
        self, messages: list[Message], *, timeout_s: float
    ) -> AsyncIterator[StreamItem]:
        payload = {
            "model": self._model,
            "messages": [_to_wire(m) for m in messages],
            "stream": True,
            # Asks for token counts in the last chunk (Bailian and OpenAI support it; a provider
            # that ignores it just gets its tokens estimated by the gateway).
            "stream_options": {"include_usage": True},
        }
        try:
            async with (
                self._client(timeout_s) as client,
                client.stream(
                    "POST",
                    f"{self._base_url}/chat/completions",
                    headers=self._headers(),
                    json=payload,
                    timeout=timeout_s,
                ) as response,
            ):
                if response.status_code >= 400:
                    raise ModelUnavailableError(f"{self._model}: HTTP {response.status_code}")
                async for line in response.aiter_lines():
                    if not line.startswith("data:") or line.strip() == "data: [DONE]":
                        continue
                    chunk = json.loads(line[5:])
                    choices = chunk.get("choices") or []
                    delta = choices[0].get("delta", {}).get("content") if choices else None
                    if delta:
                        yield delta
                    usage = chunk.get("usage")
                    if usage:
                        yield Usage(
                            int(usage.get("prompt_tokens", 0)),
                            int(usage.get("completion_tokens", 0)),
                        )
        except httpx.TimeoutException as error:
            raise ModelTimeoutError(f"{self._model} timed out while streaming") from error
        except httpx.HTTPError as error:
            raise ModelUnavailableError(f"{self._model}: {error}") from error
