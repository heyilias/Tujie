"""The user's own models, chosen in the app's Settings: a cloud API (their key) or a local model
(Ollama, LM Studio: text only). They replace config.yaml's model set while the agent runs;
`default` puts config.yaml's back. Nothing changes until the app sends a choice, so an agent
that is never told keeps config.yaml's models exactly.

The key arrives from the app's main process over 127.0.0.1 and lives only in the client object:
it is never logged or sent back (GET /runtime/models answers the mode and the model names)."""

from __future__ import annotations

import time
from typing import Literal

from pydantic import BaseModel, Field

from tujie_agent.adapters.models import OpenAICompatibleClient, with_capabilities
from tujie_agent.gateway import (
    CostingClient,
    FallbackChain,
    ModelGateway,
    RetryingClient,
    TimeoutClient,
)
from tujie_agent.pipeline.errors import ConfigError, ModelTimeoutError, ModelUnavailableError
from tujie_agent.ports.models import Message, ModelClient, Role

TEXT_ROLES: tuple[Role, ...] = ("router", "filler", "narrator")
ALL_ROLES: tuple[Role, ...] = (*TEXT_ROLES, "vision")
LOCAL_URL = "http://127.0.0.1:11434/v1"  # Ollama's OpenAI-compatible endpoint
# A local model on a laptop CPU/GPU is several times slower than a cloud one.
LOCAL_SLOWDOWN = 4.0

Mode = Literal["default", "cloud", "local"]


class ModelRuntime(BaseModel):
    mode: Mode
    base_url: str | None = Field(default=None, max_length=500)
    api_key: str | None = Field(default=None, max_length=500)
    text_model: str | None = Field(default=None, max_length=200)
    vision_model: str | None = Field(default=None, max_length=200)
    """Cloud only: reads formulas and sees the selection's picture. Local is text only."""


class RuntimeStatus(BaseModel):
    mode: Mode
    models: dict[str, list[str]]


class RuntimeTest(BaseModel):
    ok: bool
    ms: int
    message: str


def _client(runtime: ModelRuntime, model: str) -> ModelClient:
    base_url = (runtime.base_url or (LOCAL_URL if runtime.mode == "local" else "")).strip()
    if not base_url:
        raise ConfigError("the API address is missing")
    if not base_url.startswith(("http://", "https://")):
        raise ConfigError("the API address must start with http:// or https://")
    if not model.strip():
        raise ConfigError("the model name is missing")
    # Local servers ignore the key, but the header must not be empty.
    key = (runtime.api_key or "").strip() or ("local" if runtime.mode == "local" else "")
    if not key:
        raise ConfigError("the API key is missing")
    return OpenAICompatibleClient(base_url=base_url, api_key=key, model=model.strip())


def chains_for(runtime: ModelRuntime) -> dict[Role, FallbackChain]:
    """One model per role: the text model for router, filler and narrator; the vision model
    (cloud only, when given) for vision. The text model is sent images only when it is also the
    vision model; otherwise images are taken out of its requests (TextOnlyClient)."""
    text_name = (runtime.text_model or "").strip()
    vision_name = (runtime.vision_model or "").strip() if runtime.mode == "cloud" else ""
    text = with_capabilities(_client(runtime, text_name), vision=text_name == vision_name)

    def wrap(client: ModelClient) -> ModelClient:
        # A timeout is not retried, as in config's chains.
        return CostingClient(RetryingClient(TimeoutClient(client), retry_timeouts=False), {})

    chains: dict[Role, FallbackChain] = {role: FallbackChain([wrap(text)]) for role in TEXT_ROLES}
    if vision_name:
        chains["vision"] = FallbackChain([wrap(_client(runtime, vision_name))])
    return chains


class RuntimeModels:
    """Holds config.yaml's models (taken when the agent starts) so `default` can put them back."""

    def __init__(self, gateway: ModelGateway) -> None:
        self._gateway = gateway
        self._default = gateway.snapshot()
        self.mode: Mode = "default"

    def apply(self, runtime: ModelRuntime) -> None:
        """Raises ConfigError (and changes nothing) when the choice is incomplete."""
        if runtime.mode == "default":
            self._gateway.replace(*self._default)
        else:
            chains = chains_for(runtime)
            _, timeouts, streams, _ = self._default
            if runtime.mode == "local":
                timeouts = {role: t * LOCAL_SLOWDOWN for role, t in timeouts.items()}
                streams = {role: t * LOCAL_SLOWDOWN for role, t in streams.items()}
            self._gateway.replace(chains, timeouts, streams, {})
        self.mode = runtime.mode

    def status(self) -> RuntimeStatus:
        gateway = self._gateway
        models = {r: gateway.models_for(r) for r in ALL_ROLES if gateway.has(r)}
        return RuntimeStatus(mode=self.mode, models=models)


async def check_runtime(runtime: ModelRuntime, timeout_s: float = 20.0) -> RuntimeTest:
    """Asks the text model for one word, to check the address, key and model name."""
    if runtime.mode == "default":
        return RuntimeTest(ok=True, ms=0, message="default")
    started = time.perf_counter()

    def elapsed() -> int:
        return int((time.perf_counter() - started) * 1000)

    try:
        client = _client(runtime, runtime.text_model or "")
        await client.complete(
            [Message(role="user", content="Reply with exactly: OK")],
            json_output=False,
            timeout_s=timeout_s,
        )
    except ConfigError as error:
        return RuntimeTest(ok=False, ms=0, message=error.message)
    except ModelTimeoutError:
        return RuntimeTest(ok=False, ms=elapsed(), message=f"no answer in {timeout_s:g} s")
    except ModelUnavailableError as error:
        return RuntimeTest(ok=False, ms=elapsed(), message=_without_key(str(error), runtime))
    except Exception as error:  # a reply that is not an OpenAI chat answer
        return RuntimeTest(
            ok=False, ms=elapsed(), message=f"unexpected reply ({type(error).__name__})"
        )
    return RuntimeTest(ok=True, ms=elapsed(), message="connected")


def _without_key(message: str, runtime: ModelRuntime) -> str:
    """The error for the user, never with their key in it, at most 300 characters."""
    key = (runtime.api_key or "").strip()
    if key:
        message = message.replace(key, "***")
    return message[:300]
