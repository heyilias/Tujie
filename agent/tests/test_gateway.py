from __future__ import annotations

import pytest

from tujie_agent.adapters.models import FakeModelClient
from tujie_agent.gateway import CostingClient, FallbackChain, ModelGateway, RetryingClient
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
