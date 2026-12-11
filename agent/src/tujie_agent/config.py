"""Settings: config.yaml (behaviour) + environment / .env (secrets), validated at startup."""

from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Literal

import yaml
from dotenv import load_dotenv
from pydantic import BaseModel, ConfigDict, Field, model_validator

from tujie_agent.ports.models import Role

AGENT_DIR = Path(__file__).resolve().parents[2]
REPO_DIR = AGENT_DIR.parent


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class ServerSettings(_Strict):
    host: str = "127.0.0.1"
    port: int = 8765


class PipelineSettings(_Strict):
    """`profiles` name step lists; `profile` picks the one that runs (env TUJIE_PIPELINE overrides
    it). `live` calls the models; `fixture` replays fixture specs offline."""

    profile: str = "live"
    profiles: dict[str, list[str]]
    fixture_spec: str | None = None
    fixtures_dir: str | None = "../contracts/fixtures"

    @model_validator(mode="after")
    def _known_profile(self) -> PipelineSettings:
        if self.profile not in self.profiles:
            raise ValueError(f"pipeline.profile '{self.profile}' is not in pipeline.profiles")
        return self

    @property
    def steps(self) -> list[str]:
        return self.profiles[self.profile]

    def with_profile(self, profile: str) -> PipelineSettings:
        return self.model_validate({**self.model_dump(), "profile": profile})


class Features(_Strict):
    voice_input: bool = True
    example_button: bool = True
    glossary: bool = True
    trace_panel: bool = True
    crop_to_filler: bool = True
    """Send the selection's picture to the filler when its model can see images (`vision: true`).
    The OCR text stays the grounding truth either way."""
    filler_chooses_type: bool = False
    """A text selection skips the router: the filler chooses the visual type in the same call
    that writes the spec (one model call instead of two, ~2 s sooner)."""
    narration_in_fill: bool = False
    """The filler writes the narration (lesson and segments) right after the spec, in the same
    reply: no separate narrator call. The spec is handed on the moment its part is complete."""
    table_tour: bool = False
    """A screenshot of a table is toured on the table itself (a figure tour that grades each
    column's cells), read from the picture: OCR mangles a table's maths and drops cells. Needs
    `crop_to_filler` and a filler that can see images."""


class VisualSettings(_Strict):
    enabled: list[str]


class GroundingSettings(_Strict):
    fuzzy_threshold: int = Field(90, ge=50, le=100)
    max_ungrounded_ratio: float = Field(0.2, ge=0, le=1)


class Limits(_Strict):
    source_chars: int = 1500
    # Past this many seconds into a request, a broken spec is not sent back for repair: the
    # fallback card is shown at once rather than after another slow model call.
    repair_budget_s: float = Field(20.0, gt=0)
    second_repair_budget_s: float = Field(30.0, gt=0)
    """A second repair call only this early, when the first repair was still wrong."""


class RoutingSettings(_Strict):
    skip_router_for: list[Literal["table", "code", "formula"]] = ["table", "code", "formula"]
    """A selection that is mostly one region of these kinds, with no question, gets the kind's
    visual type without a router call (one model round trip less). [] always asks the router."""
    router_budget_s: float = Field(6.0, gt=0)
    """The router role as a whole (retries and fallbacks included) gets this long; then the
    region kind's default type is used, so the drawing never waits on a slow router."""


class OcrSettings(_Strict):
    engine: Literal["windows", "paddle", "none"] = "windows"
    """windows: built-in Windows OCR (fast, no layout model). paddle: PaddleOCR + PP-DocLayout
    (`uv sync --extra ocr`; slower on CPU, finds formulas and figures). none: clipboard only."""
    lang: str = "ch"
    layout: bool = True
    layout_model: str = "PP-DocLayout-L"


TtsEngineName = Literal["kokoro", "edge", "qwen_opendev", "windows", "bailian"]


class VoiceSettings(_Strict):
    tts_engine: Literal["windows", "bailian", "none"] = "windows"
    """windows: the voices installed in Windows, free and local, with word timings.
    bailian: CosyVoice (needs the provider's key), no word timings. Unused when `tts_chain`
    is set."""
    tts_chain: list[TtsEngineName] = []
    """The voice as a fallback chain, best first: kokoro (Kokoro int8 on the CPU, offline, free,
    estimated word timings), edge (Microsoft Edge neural voices, free,
    word timings), qwen_opendev (qwen3-tts-flash through OpenDev, estimated word timings),
    windows (local, offline), bailian (CosyVoice). Engines that are not available (no key, not
    installed) are left out."""
    tts_first_byte_s: dict[str, float] = {"edge": 5.0, "qwen_opendev": 8.0}
    """Per engine: a clip with no audio this long goes to the next engine."""
    tts_cooldown_s: float = 30.0
    """An engine that just failed is skipped this long."""
    kokoro_dir: str = "models/kokoro"
    """Where kokoro-v1.0.int8.onnx and voices-v1.0.bin are (relative to the agent folder)."""
    kokoro_voices: dict[Literal["zh", "en"], str] = {"en": "af_heart", "zh": "zf_xiaoxiao"}
    kokoro_speed: float = 1.0
    edge_voices: dict[Literal["zh", "en"], str] = {
        "en": "en-US-AvaMultilingualNeural",
        "zh": "zh-CN-XiaoxiaoNeural",
    }
    edge_rate: str = "-5%"
    """Edge's speaking rate, relative to normal ("-5%" is a little slower)."""
    qwen_provider: str = "opendev"
    qwen_model: str = "qwen3-tts-flash"
    qwen_voices: dict[Literal["zh", "en"], str] = {"en": "Cherry", "zh": "Cherry"}
    windows_voices: dict[Literal["zh", "en"], str] = {
        "zh": "Microsoft Huihui",
        "en": "Microsoft Zira",
    }
    """A voice's display name, or the start of it; the first voice of the language otherwise."""
    windows_rate: float = 1.0
    """Speaking rate of the Windows voices (0.5-6.0; 1.0 is normal)."""
    provider: str = "bailian"
    asr_model: str = "qwen3-asr-flash"
    asr_backup_provider: str = "opendev_openai"
    """Speech in when `provider` has no key: an OpenAI-style /audio/transcriptions."""
    asr_backup_model: str = "whisper-1"
    tts_model: str = "cosyvoice-v2"
    voices: dict[Literal["zh", "en"], str] = {"zh": "longxiaochun_v2", "en": "longxiaochun_v2"}
    sample_rate: int = 22050
    tts_timeout_s: float = 10.0
    asr_timeout_s: float = 15.0
    tts_cny_per_10k_chars: float = 0.0


class PromptSettings(_Strict):
    """Which version of each prompt runs: prompts/<name>.<version>.md. A changed prompt is a
    new file, so the eval can compare versions side by side."""

    version: str = "v1"
    pinned: dict[str, str] = {}
    """Per prompt (e.g. `formula_reader`, `visuals/flow`), a version that replaces `version`."""


class StorageSettings(_Strict):
    sqlite_path: str | None = None
    """None keeps memory in RAM (lost on restart). `~` is expanded."""


class ProviderSettings(_Strict):
    base_url: str | None = None
    base_url_env: str | None = None
    """When both are set, a non-empty value of this env variable wins over `base_url`."""
    api_key_env: str
    api: Literal["openai", "anthropic"] = "openai"
    """Wire format: `openai` (POST <base>/chat/completions) or `anthropic` (POST <base>/messages,
    with prompt caching; OpenDev serves both, the native one answers faster)."""

    @model_validator(mode="after")
    def _has_url(self) -> ProviderSettings:
        if self.base_url is None and self.base_url_env is None:
            raise ValueError("set base_url, base_url_env or both")
        return self


class ModelChoice(_Strict):
    provider: str
    model: str
    model_env: str | None = None
    """Env variable (e.g. ZHIPU_MODEL in .env) that, when set and non-empty, replaces `model`."""
    vision: bool = False
    """The model can see images. Images are only ever sent to models marked so."""

    @model_validator(mode="after")
    def _model_from_env(self) -> ModelChoice:
        override = os.environ.get(self.model_env, "").strip() if self.model_env else ""
        if override and override != self.model:
            return self.model_copy(update={"model": override})
        return self


class Settings(_Strict):
    server: ServerSettings = ServerSettings()
    pipeline: PipelineSettings
    features: Features = Features()
    visuals: VisualSettings
    default_language: Literal["zh", "en"] = "en"
    """The answer's language when the question does not show one (decision: English)."""
    prompts: PromptSettings = PromptSettings()
    grounding: GroundingSettings = GroundingSettings()
    limits: Limits = Limits()
    routing: RoutingSettings = RoutingSettings()
    ocr: OcrSettings = OcrSettings()
    voice: VoiceSettings = VoiceSettings()
    storage: StorageSettings = StorageSettings()
    timeouts_s: dict[Role, float]
    stream_timeouts_s: dict[Role, float] = {}
    first_token_timeouts_s: dict[Role, float] = {}
    hedge_after_s: dict[Role, float] = {}
    model_cooldown_s: float = 120.0
    """A model that just failed is skipped by every role this long (unless all have failed)."""
    """A stream whose first text takes longer than this moves on to the next model of the chain
    (a proxy that buffers the whole reply would otherwise hold the role until it finishes)."""
    providers: dict[str, ProviderSettings]
    models: str | None = None
    """Name of the entry in `model_sets` that serves the roles (env TUJIE_MODELS overrides)."""
    model_sets: dict[str, dict[Role, list[ModelChoice]]] = {}
    model_set_timeouts_s: dict[str, dict[Role, float]] = {}
    """Per model set, time limits that replace those in `timeouts_s` (slower test models)."""
    roles: dict[Role, list[ModelChoice]]
    prices_cny_per_million: dict[str, tuple[float, float]] = {}

    @model_validator(mode="before")
    @classmethod
    def _roles_from_model_set(cls, data: Any) -> Any:
        """`roles` (and any time limits of its own) come from the chosen model set,
        unless `roles` is given directly."""
        if not isinstance(data, dict) or data.get("roles") is not None:
            return data
        sets, chosen = data.get("model_sets") or {}, data.get("models")
        if chosen is None:
            return data
        if chosen not in sets:
            raise ValueError(f"models: '{chosen}' is not in model_sets ({sorted(sets)})")
        overrides = (data.get("model_set_timeouts_s") or {}).get(chosen) or {}
        timeouts = {**(data.get("timeouts_s") or {}), **overrides}
        return {**data, "roles": sets[chosen], "timeouts_s": timeouts}

    @model_validator(mode="after")
    def _roles_use_known_providers(self) -> Settings:
        for role, chain in self.roles.items():
            if not chain:
                raise ValueError(f"role '{role}' has no models")
            for choice in chain:
                if choice.provider not in self.providers:
                    raise ValueError(f"role '{role}' uses unknown provider '{choice.provider}'")
            if role not in self.timeouts_s:
                raise ValueError(f"role '{role}' has no timeout in timeouts_s")
        for choice in self.roles.get("vision", []):
            if not choice.vision:
                raise ValueError(f"role 'vision' uses '{choice.model}', not marked `vision: true`")
        if self.voice.provider not in self.providers:
            raise ValueError(f"voice uses unknown provider '{self.voice.provider}'")
        return self

    def resolve_path(self, value: str) -> Path:
        path = Path(value)
        return path if path.is_absolute() else (AGENT_DIR / path).resolve()


def load_settings(path: Path | None = None) -> Settings:
    load_dotenv(REPO_DIR / ".env")
    config_path = path or Path(os.environ.get("TUJIE_CONFIG", AGENT_DIR / "config.yaml"))
    with open(config_path, encoding="utf-8") as handle:
        data = yaml.safe_load(handle)
    profile = os.environ.get("TUJIE_PIPELINE")
    if profile:
        data.setdefault("pipeline", {})["profile"] = profile
    models = os.environ.get("TUJIE_MODELS")
    if models:
        data["models"] = models
    # For a container (see agent/Dockerfile): listen on all its interfaces, and use engines that
    # run on Linux, since Windows OCR and Windows voices do not.
    for env, section, key in _ENV_OVERRIDES:
        value = os.environ.get(env, "").strip()
        if value:
            data.setdefault(section, {})[key] = value
    return Settings.model_validate(data)


_ENV_OVERRIDES = (
    ("TUJIE_HOST", "server", "host"),
    ("TUJIE_OCR_ENGINE", "ocr", "engine"),
    ("TUJIE_TTS_ENGINE", "voice", "tts_engine"),
)
