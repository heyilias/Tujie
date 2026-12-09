"""The Anthropic Messages adapter: wire format, streaming, prompt-cache usage and its cost."""

from __future__ import annotations

import json
from typing import Any

import httpx
import pytest

from tujie_agent.adapters.models import AnthropicMessagesClient
from tujie_agent.config import Settings
from tujie_agent.container import ProviderConnections, real_client_factory
from tujie_agent.gateway import CostingClient
from tujie_agent.pipeline.errors import ModelUnavailableError
from tujie_agent.ports.models import Message, Usage

SYSTEM = [Message("system", "fixed rules"), Message("system", "worked example")]


def _sse(*events: dict[str, Any]) -> bytes:
    return b"".join(f"event: x\ndata: {json.dumps(e)}\n\n".encode() for e in events)


STREAM = _sse(
    {
        "type": "message_start",
        "message": {
            "usage": {
                "input_tokens": 50,
                "cache_read_input_tokens": 1000,
                "cache_creation_input_tokens": 200,
            }
        },
    },
    {"type": "content_block_start", "index": 0, "content_block": {"type": "text", "text": ""}},
    {"type": "content_block_delta", "delta": {"type": "text_delta", "text": '{"a"'}},
    {"type": "content_block_delta", "delta": {"type": "text_delta", "text": ": 1}"}},
    {"type": "message_delta", "usage": {"output_tokens": 7}},
    {"type": "message_stop"},
)


def _client(handler: Any) -> AnthropicMessagesClient:
    http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return AnthropicMessagesClient(
        base_url="https://proxy.test/v1/", api_key="k", model="claude-sonnet-4-6", http=http
    )


async def test_a_stream_sends_cached_system_blocks_and_the_image_first() -> None:
    sent: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        sent.append(request)
        return httpx.Response(200, content=STREAM)

    user = Message("user", "explain", image_png_base64="aW1n")
    items = [item async for item in _client(handler).stream([*SYSTEM, user], timeout_s=5)]

    assert items[:2] == ['{"a"', ": 1}"]
    assert items[2] == Usage(1250, 7, cache_read_tokens=1000, cache_write_tokens=200)
    [request] = sent
    assert str(request.url) == "https://proxy.test/v1/messages"
    assert request.headers["x-api-key"] == "k"
    assert request.headers["anthropic-version"] == "2023-06-01"
    body = json.loads(request.content)
    assert body["stream"] is True and body["max_tokens"] > 1000
    assert body["system"] == [
        {"type": "text", "text": "fixed rules", "cache_control": {"type": "ephemeral"}},
        {"type": "text", "text": "worked example", "cache_control": {"type": "ephemeral"}},
    ]
    [turn] = body["messages"]
    assert turn["role"] == "user"
    assert [block["type"] for block in turn["content"]] == ["image", "text"]
    assert turn["content"][0]["source"] == {
        "type": "base64",
        "media_type": "image/png",
        "data": "aW1n",
    }


async def test_complete_reads_the_text_and_cache_usage() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        assert "stream" not in json.loads(request.content)
        return httpx.Response(
            200,
            json={
                "content": [{"type": "text", "text": "hi"}],
                "usage": {"input_tokens": 10, "cache_read_input_tokens": 90, "output_tokens": 2},
            },
        )

    result = await _client(handler).complete(
        [Message("user", "hello")], json_output=True, timeout_s=5
    )
    assert (result.text, result.tokens_in, result.tokens_out) == ("hi", 100, 2)
    assert result.cache_read_tokens == 90


async def test_errors_become_an_unavailable_model() -> None:
    def overloaded(request: httpx.Request) -> httpx.Response:
        return httpx.Response(529, json={"type": "error"})

    with pytest.raises(ModelUnavailableError):
        await _client(overloaded).complete([Message("user", "x")], json_output=False, timeout_s=5)

    def mid_stream(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=_sse({"type": "error", "error": {"type": "overloaded"}}))

    with pytest.raises(ModelUnavailableError):
        _ = [item async for item in _client(mid_stream).stream([Message("user", "x")], timeout_s=5)]


async def test_cached_input_is_costed_at_a_tenth_and_writes_at_a_premium() -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=STREAM)

    costing = CostingClient(_client(handler), {"claude-sonnet-4-6": (10.0, 100.0)})
    items = [item async for item in costing.stream([Message("user", "x")], timeout_s=5)]
    usage = items[-1]
    assert isinstance(usage, Usage)
    expected = (50 * 10 + 1000 * 10 * 0.1 + 200 * 10 * 1.25 + 7 * 100) / 1_000_000
    assert usage.cost_cny == pytest.approx(expected, abs=1e-6)


def test_a_provider_with_api_anthropic_gets_the_messages_adapter(
    live_settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("OPENDEV_BASE_URL", "https://proxy.test/v1")
    monkeypatch.setenv("OPENDEV_API_KEY", "k")
    assert live_settings.providers["opendev"].api == "anthropic"
    build = real_client_factory(live_settings, ProviderConnections(live_settings))
    filler = live_settings.model_sets["claude"]["filler"][0]
    assert filler.provider == "opendev"
    assert isinstance(build(filler), AnthropicMessagesClient)


def test_a_provider_can_skip_the_environment_proxy(
    live_settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setenv("HTTPS_PROXY", "http://127.0.0.1:9")
    connections = ProviderConnections(live_settings)
    assert live_settings.providers["opendev"].env_proxy is False
    assert connections.client("opendev").trust_env is False
    assert connections.client("zhipu").trust_env is True
