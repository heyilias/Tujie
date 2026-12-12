"""The user's own models from Settings: swapped in at runtime, put back with `default`."""

from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from tests.conftest import offline_container
from tujie_agent.adapters.models.capabilities import TextOnlyClient
from tujie_agent.api import create_app
from tujie_agent.config import Settings
from tujie_agent.runtime_models import ModelRuntime, chains_for, check_runtime

TOKEN = "t"
AUTH = {"X-TuJie-Token": TOKEN}


def _client(settings: Settings) -> TestClient:
    return TestClient(create_app(offline_container(settings)[0], TOKEN))


def _innermost(chain: object) -> object:
    client = chain._clients[0]  # type: ignore[attr-defined]
    while hasattr(client, "_inner"):
        if isinstance(client, TextOnlyClient):
            return client
        client = client._inner
    return client


def test_nothing_changes_until_the_app_sends_a_choice(settings: Settings) -> None:
    container = offline_container(settings)[0]
    before = {role: container.gateway.models_for(role) for role in settings.roles}
    client = TestClient(create_app(container, TOKEN))
    status = client.get("/runtime/models", headers=AUTH).json()
    assert status["mode"] == "default"
    assert status["models"] == before


def test_a_cloud_key_serves_every_role_and_vision(settings: Settings) -> None:
    client = _client(settings)
    body = {
        "mode": "cloud",
        "base_url": "https://api.example.test/v1",
        "api_key": "sk-user",
        "text_model": "qwen-plus",
        "vision_model": "qwen-vl-max",
    }
    reply = client.put("/runtime/models", headers=AUTH, json=body)
    assert reply.status_code == 200
    assert reply.json() == {
        "mode": "cloud",
        "models": {
            "router": ["qwen-plus"],
            "filler": ["qwen-plus"],
            "narrator": ["qwen-plus"],
            "vision": ["qwen-vl-max"],
        },
    }
    assert "sk-user" not in reply.text


def test_a_text_model_is_never_sent_images() -> None:
    chains = chains_for(
        ModelRuntime(
            mode="cloud",
            base_url="https://x.test/v1",
            api_key="k",
            text_model="t",
            vision_model="v",
        )
    )
    assert isinstance(_innermost(chains["filler"]), TextOnlyClient)
    assert not isinstance(_innermost(chains["vision"]), TextOnlyClient)
    same = chains_for(
        ModelRuntime(
            mode="cloud",
            base_url="https://x.test/v1",
            api_key="k",
            text_model="m",
            vision_model="m",
        )
    )
    assert not isinstance(_innermost(same["filler"]), TextOnlyClient)


def test_a_local_model_is_text_only(settings: Settings) -> None:
    client = _client(settings)
    reply = client.put(
        "/runtime/models", headers=AUTH, json={"mode": "local", "text_model": "qwen2.5:7b"}
    )
    assert reply.status_code == 200
    assert "vision" not in reply.json()["models"]
    assert reply.json()["models"]["filler"] == ["qwen2.5:7b"]


def test_default_puts_the_config_models_back(settings: Settings) -> None:
    client = _client(settings)
    before = client.get("/runtime/models", headers=AUTH).json()
    client.put("/runtime/models", headers=AUTH, json={"mode": "local", "text_model": "llama3"})
    assert client.put("/runtime/models", headers=AUTH, json={"mode": "default"}).json() == before


def test_a_cloud_choice_without_a_key_is_refused_and_changes_nothing(settings: Settings) -> None:
    client = _client(settings)
    before = client.get("/runtime/models", headers=AUTH).json()
    reply = client.put(
        "/runtime/models",
        headers=AUTH,
        json={"mode": "cloud", "base_url": "https://x.test/v1", "text_model": "m"},
    )
    assert reply.status_code == 422
    assert "key" in reply.json()["detail"]
    assert client.get("/runtime/models", headers=AUTH).json() == before


def test_the_check_reports_what_is_missing(settings: Settings) -> None:
    client = _client(settings)
    reply = client.post(
        "/runtime/models/test", headers=AUTH, json={"mode": "cloud", "api_key": "k"}
    )
    assert reply.json() == {"ok": False, "ms": 0, "message": "the API address is missing"}


@pytest.mark.asyncio
async def test_the_check_reports_a_server_that_is_not_there() -> None:
    # Port 9 (discard) on this computer: nothing listens, the connection is refused at once.
    result = await check_runtime(
        ModelRuntime(mode="local", base_url="http://127.0.0.1:9/v1", text_model="m"),
        timeout_s=5,
    )
    assert result.ok is False
    assert result.message


def test_runtime_routes_need_the_token(settings: Settings) -> None:
    assert _client(settings).get("/runtime/models").status_code == 401
