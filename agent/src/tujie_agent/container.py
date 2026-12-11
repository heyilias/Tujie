"""Composition root: the ONLY place that knows which concrete classes are used.

It reads Settings and wires adapters, registries, the gateway and the pipeline together.
Tests build the same container with fakes: `build_container(settings, client_factory=...,
adapters=Adapters(...))` (see tests/conftest.py), so no test needs the network or a key.
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from collections.abc import Callable, Mapping
from dataclasses import dataclass, field
from pathlib import Path

import httpx

from tujie_agent.adapters.models import (
    AnthropicMessagesClient,
    OpenAICompatibleClient,
    with_capabilities,
)
from tujie_agent.adapters.ocr import (
    PaddleLayoutDetector,
    PaddleOcrEngine,
    WindowsOcrEngine,
    ocr_available,
    windows_ocr_available,
)
from tujie_agent.adapters.storage import (
    InMemoryAudio,
    InMemoryCache,
    InMemoryGlossary,
    SqliteCache,
    SqliteDatabase,
    SqliteGlossary,
)
from tujie_agent.adapters.voice import (
    CosyVoiceTts,
    EdgeTts,
    KokoroTts,
    OpenAiTranscribe,
    QwenAsr,
    SpeechApiTts,
    TtsChain,
    WindowsTts,
    edge_available,
    kokoro_available,
    windows_voices_available,
)
from tujie_agent.anchors import build_anchor_registry
from tujie_agent.config import ModelChoice, Settings
from tujie_agent.gateway import (
    CostingClient,
    FallbackChain,
    ModelGateway,
    ModelHealth,
    RetryingClient,
    TimeoutClient,
)
from tujie_agent.pipeline.errors import ConfigError, ModelUnavailableError
from tujie_agent.pipeline.fallback_card import TextCardFallback
from tujie_agent.pipeline.orchestrator import Orchestrator
from tujie_agent.pipeline.prompts import PromptLibrary
from tujie_agent.pipeline.steps import StepDeps, build_step_registry
from tujie_agent.ports.models import ModelClient, Role
from tujie_agent.ports.ocr import LayoutDetector, OcrEngine
from tujie_agent.ports.storage import AudioRepo, CacheRepo, GlossaryRepo
from tujie_agent.ports.voice import AsrEngine, TtsEngine
from tujie_agent.readers import build_reader_registry
from tujie_agent.visuals import build_visual_registry

log = logging.getLogger(__name__)

ClientFactory = Callable[[ModelChoice], ModelClient]


@dataclass
class Adapters:
    """The vendor adapters besides the models. None = not available (the feature degrades)."""

    ocr: OcrEngine | None = None
    layout: LayoutDetector | None = None
    tts: TtsEngine | None = None
    asr: AsrEngine | None = None


KEEPALIVE_S = 120.0  # httpx closes idle connections after 5 s by default: too soon to stay warm
WARM_TIMEOUT_S = 5.0


class ProviderConnections:
    """One HTTP client per model provider, shared by all its models, so every call reuses a warm
    connection. `warm()` opens them ahead of the first request (at startup, and when the app
    says a selection is coming) with a cheap GET /models: no tokens, no cost. It never raises:
    a provider without a key is skipped, one that fails is only logged."""

    def __init__(
        self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        self._settings = settings
        self._transport = transport
        self._clients: dict[str, httpx.AsyncClient] = {}

    def client(self, provider: str) -> httpx.AsyncClient:
        if provider not in self._clients:
            self._clients[provider] = httpx.AsyncClient(
                transport=self._transport,
                limits=httpx.Limits(keepalive_expiry=KEEPALIVE_S),
            )
        return self._clients[provider]

    def used(self) -> list[str]:
        """The providers that serve a role, in config order."""
        names = [choice.provider for chain in self._settings.roles.values() for choice in chain]
        return list(dict.fromkeys(names))

    async def warm(self) -> dict[str, str]:
        """provider -> "<ms> ms", "no key" or the error, for the log and the tests."""

        async def one(provider: str) -> tuple[str, str]:
            base_url, api_key = _provider_url_and_key(self._settings, provider)
            if not base_url or not api_key:
                return provider, "no key"
            started = time.perf_counter()
            try:
                await self.client(provider).get(
                    f"{base_url.rstrip('/')}/models",
                    headers=_auth_headers(self._settings, provider, api_key),
                    timeout=WARM_TIMEOUT_S,
                )
            except Exception as error:  # warming is best effort
                return provider, f"failed ({type(error).__name__})"
            return provider, f"{int((time.perf_counter() - started) * 1000)} ms"

        results = dict(await asyncio.gather(*(one(p) for p in self.used())))
        log.info("warmed model connections: %s", results)
        return results

    async def aclose(self) -> None:
        clients, self._clients = list(self._clients.values()), {}
        for client in clients:
            await client.aclose()


@dataclass
class Container:
    settings: Settings
    orchestrator: Orchestrator
    gateway: ModelGateway
    cache: CacheRepo
    glossary: GlossaryRepo
    audio: AudioRepo
    asr: AsrEngine | None = None
    """None when no speech recogniser is available: POST /voice then answers 501."""
    adapters: Adapters = field(default_factory=Adapters)
    connections: ProviderConnections | None = None
    """The shared provider connections; None when the models are fakes (tests)."""

    async def warm(self) -> dict[str, str]:
        voice = getattr(self.adapters.tts, "warm", None)
        voice_task = asyncio.create_task(asyncio.to_thread(voice)) if callable(voice) else None
        results = await self.connections.warm() if self.connections is not None else {}
        if voice_task is not None:
            await voice_task
        return results

    async def aclose(self) -> None:
        if self.connections is not None:
            await self.connections.aclose()


def _auth_headers(settings: Settings, provider: str, api_key: str) -> dict[str, str]:
    if settings.providers[provider].api == "anthropic":
        return {"x-api-key": api_key, "anthropic-version": "2023-06-01"}
    return {"Authorization": f"Bearer {api_key}"}


def _provider_url_and_key(settings: Settings, provider_name: str) -> tuple[str, str]:
    provider = settings.providers[provider_name]
    base_url = os.environ.get(provider.base_url_env or "", "").strip() or provider.base_url or ""
    return base_url, os.environ.get(provider.api_key_env, "")


def real_client_factory(
    settings: Settings, connections: ProviderConnections | None = None
) -> ClientFactory:
    def build(choice: ModelChoice) -> ModelClient:
        base_url, api_key = _provider_url_and_key(settings, choice.provider)
        if not base_url or not api_key:
            provider = settings.providers[choice.provider]
            missing = provider.base_url_env if not base_url else provider.api_key_env
            raise ConfigError(f"{missing} is not set in .env (needed by {choice.provider})")
        http = connections.client(choice.provider) if connections is not None else None
        if settings.providers[choice.provider].api == "anthropic":
            return AnthropicMessagesClient(
                base_url=base_url, api_key=api_key, model=choice.model, http=http
            )
        return OpenAICompatibleClient(
            base_url=base_url, api_key=api_key, model=choice.model, http=http
        )

    return build


def real_adapters(settings: Settings) -> Adapters:
    """Real adapters for whatever is installed and has a key. Missing ones are logged, not fatal:
    the agent still explains clipboard text without OCR, and draws without voice."""
    adapters = Adapters()
    if settings.ocr.engine == "windows":
        if windows_ocr_available():
            adapters.ocr = WindowsOcrEngine()
        else:
            log.warning("Windows OCR is not available (not Windows, or no OCR language)")
    elif settings.ocr.engine == "paddle":
        if ocr_available():
            adapters.ocr = PaddleOcrEngine(settings.ocr.lang)
            if settings.ocr.layout:
                adapters.layout = PaddleLayoutDetector(settings.ocr.layout_model)
        else:
            log.warning("PaddleOCR is not installed (uv sync --extra ocr): clipboard text only")
    voice = settings.voice
    base_url, api_key = _provider_url_and_key(settings, voice.provider)
    if voice.tts_chain:
        adapters.tts = voice_chain(settings)
    elif voice.tts_engine == "windows":
        if windows_voices_available():
            adapters.tts = WindowsTts(voice.windows_voices, voice.windows_rate)
        else:
            log.warning("no Windows voice is installed: narration is off")
    elif voice.tts_engine == "bailian" and api_key:
        adapters.tts = CosyVoiceTts(
            api_key=api_key,
            model=voice.tts_model,
            voices=dict(voice.voices),
            sample_rate=voice.sample_rate,
            timeout_s=voice.tts_timeout_s,
        )
    if api_key and base_url:
        adapters.asr = QwenAsr(
            base_url=base_url,
            api_key=api_key,
            model=voice.asr_model,
            timeout_s=voice.asr_timeout_s,
        )
    if adapters.asr is None and voice.asr_backup_provider:
        backup_url, backup_key = _provider_url_and_key(settings, voice.asr_backup_provider)
        if backup_url and backup_key:
            adapters.asr = OpenAiTranscribe(
                base_url=backup_url,
                api_key=backup_key,
                model=voice.asr_backup_model,
                timeout_s=voice.asr_timeout_s,
            )
            log.info("no %s key: voice input uses %s", voice.provider, voice.asr_backup_model)
    if adapters.asr is None:
        log.warning("no %s key: voice input is off", voice.provider)
    return adapters


def voice_chain(settings: Settings) -> TtsEngine | None:
    """The engines of `voice.tts_chain` that are available, as one fallback chain."""
    voice = settings.voice
    first_byte = voice.tts_first_byte_s
    links: list[tuple[str, TtsEngine]] = []
    for name in voice.tts_chain:
        if name == "kokoro":
            model_dir = settings.resolve_path(voice.kokoro_dir)
            if kokoro_available(model_dir):
                links.append(
                    (
                        name,
                        KokoroTts(
                            model_dir,
                            {k: v for k, v in voice.kokoro_voices.items()},
                            voice.kokoro_speed,
                        ),
                    )
                )
            else:
                log.warning(
                    "Kokoro is not installed (uv sync --extra kokoro) or its model files are "
                    "not in %s: the Kokoro voice is skipped",
                    model_dir,
                )
        elif name == "edge":
            if edge_available():
                engine: TtsEngine = EdgeTts(
                    dict(voice.edge_voices), voice.edge_rate, first_byte.get(name, 5.0)
                )
                links.append((name, engine))
            else:
                log.warning("edge-tts is not installed: the Edge voice is skipped")
        elif name == "qwen_opendev":
            base_url, api_key = _provider_url_and_key(settings, voice.qwen_provider)
            if base_url and api_key:
                http = httpx.AsyncClient(limits=httpx.Limits(keepalive_expiry=KEEPALIVE_S))
                engine = SpeechApiTts(
                    base_url=base_url,
                    api_key=api_key,
                    model=voice.qwen_model,
                    voices=dict(voice.qwen_voices),
                    first_byte_s=first_byte.get(name, 8.0),
                    http=http,
                )
                links.append((name, engine))
            else:
                log.warning("no %s key: the Qwen voice is skipped", voice.qwen_provider)
        elif name == "windows":
            if windows_voices_available():
                links.append((name, WindowsTts(voice.windows_voices, voice.windows_rate)))
            else:
                log.warning("no Windows voice is installed: it is left out of the voice chain")
        elif name == "bailian":
            _, key = _provider_url_and_key(settings, voice.provider)
            if key:
                cosy = CosyVoiceTts(
                    api_key=key,
                    model=voice.tts_model,
                    voices=dict(voice.voices),
                    sample_rate=voice.sample_rate,
                    timeout_s=voice.tts_timeout_s,
                )
                links.append((name, cosy))
    if not links:
        log.warning("no voice of tts_chain %s is available: narration is off", voice.tts_chain)
        return None
    log.info("voice chain: %s", " -> ".join(name for name, _ in links))
    return TtsChain(links, cooldown_s=voice.tts_cooldown_s)


def build_gateway(settings: Settings, client_factory: ClientFactory) -> ModelGateway:
    prices = {model: (p[0], p[1]) for model, p in settings.prices_cny_per_million.items()}
    chains: dict[Role, FallbackChain] = {}
    health = ModelHealth(cooldown_s=settings.model_cooldown_s)  # shared: one outage, all roles
    for role, choices in settings.roles.items():
        first_token_s = settings.first_token_timeouts_s.get(role)
        # A timeout is not retried: the next model of the chain is tried instead (speed).
        clients: list[ModelClient] = [
            CostingClient(
                RetryingClient(
                    TimeoutClient(
                        with_capabilities(client_factory(choice), vision=choice.vision),
                        first_token_s,
                    ),
                    retry_timeouts=False,
                ),
                prices,
            )
            for choice in choices
        ]
        chains[role] = FallbackChain(clients, health)
    return ModelGateway(
        chains, settings.timeouts_s, settings.stream_timeouts_s, settings.hedge_after_s
    )


def _storage(settings: Settings) -> tuple[CacheRepo, GlossaryRepo]:
    path = settings.storage.sqlite_path
    if not path:
        return InMemoryCache(), InMemoryGlossary()
    db = SqliteDatabase(Path(path).expanduser())
    return SqliteCache(db), SqliteGlossary(db)


def build_container(
    settings: Settings,
    *,
    client_factory: ClientFactory | None = None,
    lazy_models: bool = True,
    adapters: Adapters | None = None,
) -> Container:
    visuals = build_visual_registry()
    unknown = set(settings.visuals.enabled) - visuals.keys()
    if unknown:
        raise ConfigError(f"visuals.enabled lists types with no agent module: {sorted(unknown)}")
    if "text_card" not in settings.visuals.enabled:
        raise ConfigError("visuals.enabled must include text_card: it is the fallback")

    connections = ProviderConnections(settings) if client_factory is None else None
    factory = client_factory or real_client_factory(settings, connections)
    if lazy_models and client_factory is None:
        factory = _lazy(factory)
    gateway = build_gateway(settings, factory)

    used = adapters if adapters is not None else real_adapters(settings)
    if not settings.features.voice_input:
        used = Adapters(ocr=used.ocr, layout=used.layout, tts=used.tts, asr=None)
    cache, glossary = _storage(settings)
    audio = InMemoryAudio()
    fixtures = settings.pipeline.fixtures_dir

    deps = StepDeps(
        readers=build_reader_registry(settings.limits.source_chars),
        anchors=build_anchor_registry(settings.grounding.fuzzy_threshold),
        visuals=visuals,
        enabled_visuals=frozenset(settings.visuals.enabled),
        max_ungrounded_ratio=settings.grounding.max_ungrounded_ratio,
        fixture_spec_path=(
            settings.resolve_path(settings.pipeline.fixture_spec)
            if settings.pipeline.fixture_spec
            else None
        ),
        source_chars=settings.limits.source_chars,
        repair_budget_s=settings.limits.repair_budget_s,
        second_repair_budget_s=settings.limits.second_repair_budget_s,
        skip_router_for=frozenset(settings.routing.skip_router_for),
        router_budget_s=settings.routing.router_budget_s,
        fixtures_dir=settings.resolve_path(fixtures) if fixtures else None,
        gateway=gateway,
        prompts=PromptLibrary(
            fixtures_dir=settings.resolve_path(fixtures) if fixtures else None,
            version=settings.prompts.version,
            pinned=settings.prompts.pinned,
        ),
        # The filler is sent the selection's picture only if its first model can see it.
        crop_to_filler=settings.features.crop_to_filler and settings.roles["filler"][0].vision,
        filler_chooses_type=settings.features.filler_chooses_type,
        narration_in_fill=settings.features.narration_in_fill,
        hook_sees_images=settings.features.crop_to_filler and settings.roles["narrator"][0].vision,
        table_tour=settings.features.table_tour
        and settings.features.crop_to_filler
        and settings.roles["filler"][0].vision,
        ocr=used.ocr,
        layout=used.layout,
        tts=used.tts,
        audio=audio,
        glossary=glossary,
        cache=cache,
        # Windows voices are free; the price is CosyVoice's.
        tts_cny_per_10k_chars=(
            settings.voice.tts_cny_per_10k_chars
            if settings.voice.tts_engine == "bailian" and not settings.voice.tts_chain
            else 0.0
        ),
    )
    step_registry = build_step_registry()
    orchestrator = Orchestrator(
        [step_registry.get(name)(deps) for name in settings.pipeline.steps],
        fallback=TextCardFallback(deps.checker),
    )

    return Container(
        settings=settings,
        orchestrator=orchestrator,
        gateway=gateway,
        cache=cache,
        glossary=glossary,
        audio=audio,
        asr=used.asr,
        adapters=used,
        connections=connections,
    )


def _lazy(factory: ClientFactory) -> ClientFactory:
    """Delays reading API keys until a model is first used, so the agent starts without keys."""

    class LazyClient:
        def __init__(self, choice: ModelChoice) -> None:
            self._choice = choice
            self._client: ModelClient | None = None

        @property
        def model(self) -> str:
            return self._choice.model

        def _get(self) -> ModelClient:
            if self._client is None:
                try:
                    self._client = factory(self._choice)
                except ConfigError as error:
                    # A missing key is an unavailable model: the gateway falls back, then the
                    # fallback policy shows a text card, and the trace says which key is missing.
                    raise ModelUnavailableError(error.message) from error
            return self._client

        async def complete(self, messages, *, json_output, timeout_s):  # type: ignore[no-untyped-def]
            return await self._get().complete(
                messages, json_output=json_output, timeout_s=timeout_s
            )

        def stream(self, messages, *, timeout_s):  # type: ignore[no-untyped-def]
            return self._get().stream(messages, timeout_s=timeout_s)

    return LazyClient


def role_models(container: Container) -> Mapping[Role, list[str]]:
    return {role: container.gateway.models_for(role) for role in container.settings.roles}
