from __future__ import annotations

import json
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import Any

import pytest

from tujie_agent.adapters.models import FakeModelClient
from tujie_agent.config import AGENT_DIR, ModelChoice, Settings, load_settings
from tujie_agent.container import Adapters, Container, build_container
from tujie_agent.contracts import ExplainRequest, Source, Spec
from tujie_agent.pipeline.errors import ModelUnavailableError, TuJieError
from tujie_agent.ports.models import ModelClient, Role

CONTRACTS = AGENT_DIR.parent / "contracts"
FIXTURES = CONTRACTS / "fixtures"

Replies = dict[str, Sequence[str | TuJieError]]


def read_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _offline(settings: Settings, profile: str, *, fast_path: bool = False) -> Settings:
    """No network, no disk: the chosen pipeline profile and in-memory storage.

    Unless `fast_path`, the classic pipeline the scripted fakes were written for: no `hook` step
    and a separate narrator call (`features.narration_in_fill` off). tests/test_hook.py and
    tests/test_inline_narration.py cover the fast path."""
    pipeline = settings.pipeline.with_profile(profile)
    features = settings.features
    if not fast_path:
        profiles = {
            name: [s for s in steps if s != "hook"] for name, steps in pipeline.profiles.items()
        }
        pipeline = pipeline.model_copy(update={"profiles": profiles})
        features = features.model_copy(update={"narration_in_fill": False})
    return settings.model_copy(
        update={
            "pipeline": pipeline,
            "features": features,
            "storage": settings.storage.model_copy(update={"sqlite_path": None}),
        }
    )


@pytest.fixture(autouse=True)
def _no_env_model_overrides(monkeypatch: pytest.MonkeyPatch) -> None:
    """A developer's .env (ZHIPU_MODEL, ZHIPU_BASE_URL) must not change what the tests load:
    an empty value is kept by load_dotenv and counts as unset."""
    for name in (
        "ZHIPU_MODEL",
        "ZHIPU_BASE_URL",
        "TUJIE_HOST",
        "TUJIE_OCR_ENGINE",
        "TUJIE_TTS_ENGINE",
    ):
        monkeypatch.setenv(name, "")
    for name in ("TUJIE_MODELS", "TUJIE_PIPELINE"):
        monkeypatch.delenv(name, raising=False)


@pytest.fixture
def settings() -> Settings:
    """The real config.yaml, on the offline `fixture` profile."""
    return _offline(load_settings(AGENT_DIR / "config.yaml"), "fixture")


@pytest.fixture
def live_settings(monkeypatch: pytest.MonkeyPatch) -> Settings:
    """The real config.yaml on the `live` profile; tests pair it with fake models.

    It uses the `glm` model set, where the filler is a different model from the router and the
    script writer, so each fake gets its own scripted replies (in the default `claude` set one
    model serves every role: see tests/test_vision.py for that set). The router is always asked
    (`features.filler_chooses_type` off): tests/test_filler_chooses.py covers the other path."""
    monkeypatch.setenv("TUJIE_MODELS", "glm")
    settings = load_settings(AGENT_DIR / "config.yaml")
    features = settings.features.model_copy(update={"filler_chooses_type": False})
    return _offline(settings.model_copy(update={"features": features}), "live")


@pytest.fixture
def claude_settings() -> Settings:
    """The default model set (Claude through OpenDev) on the `live` profile."""
    return _offline(load_settings(AGENT_DIR / "config.yaml"), "live")


@pytest.fixture
def fast_settings() -> Settings:
    """The default model set on the `live` profile as configured: the hook, and the narration
    written in the filler's reply."""
    return _offline(load_settings(AGENT_DIR / "config.yaml"), "live", fast_path=True)


def fake_factory(
    replies: Replies,
) -> tuple[Callable[[ModelChoice], ModelClient], dict[str, FakeModelClient]]:
    """Builds every configured model as a FakeModelClient. `replies` is keyed by model id; a
    model with no replies fails as unavailable, so its role falls back to the next model."""
    clients: dict[str, FakeModelClient] = {}

    def build(choice: ModelChoice) -> ModelClient:
        if choice.model not in clients:
            scripted = list(replies.get(choice.model, []))
            if not scripted:
                scripted = [ModelUnavailableError(f"{choice.model}: no fake reply")] * 20
            clients[choice.model] = FakeModelClient(choice.model, scripted)
        return clients[choice.model]

    return build, clients


def offline_container(
    settings: Settings,
    replies: Replies | None = None,
    adapters: Adapters | None = None,
) -> tuple[Container, dict[str, FakeModelClient]]:
    factory, clients = fake_factory(replies or {})
    container = build_container(settings, client_factory=factory, adapters=adapters or Adapters())
    return container, clients


def squash(names: Sequence[str], drop: Sequence[str] = ("trace",)) -> list[str]:
    """Event names without `drop`, a re-sent script counted once: the script goes out first with
    the source words only, then again each time the narrator finishes an element."""
    out: list[str] = []
    for name in names:
        if name not in drop and not (name == "script" and out and out[-1] == "script"):
            out.append(name)
    return out


def role_model(settings: Settings, role: Role, index: int = 0) -> str:
    return settings.roles[role][index].model


@pytest.fixture
def attention_source() -> Source:
    return Source.model_validate(read_json(FIXTURES / "sources" / "attention_paragraph.json"))


@pytest.fixture
def attention_spec() -> Spec:
    return Spec.model_validate(read_json(FIXTURES / "specs" / "flow_attention.json"))


@pytest.fixture
def attention_request(attention_source: Source) -> ExplainRequest:
    return ExplainRequest(screen_rect=[0, 0, 10, 10], clipboard_text=attention_source.text)
