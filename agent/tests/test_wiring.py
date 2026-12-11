"""Guards against drift between config, registries and contracts."""

from __future__ import annotations

from typing import get_args

import pytest

from tests.conftest import CONTRACTS, read_json
from tujie_agent.anchors import build_anchor_registry
from tujie_agent.config import Settings
from tujie_agent.container import build_container
from tujie_agent.contracts import Language, RegionKind, VisualTypeName
from tujie_agent.pipeline.errors import ConfigError
from tujie_agent.pipeline.steps import build_step_registry
from tujie_agent.visuals import build_visual_registry

VISUAL_TYPES = set(read_json(CONTRACTS / "common.json")["$defs"]["VisualTypeName"]["enum"])


def test_literal_aliases_match_the_contract() -> None:
    defs = read_json(CONTRACTS / "common.json")["$defs"]
    assert set(get_args(VisualTypeName)) == set(defs["VisualTypeName"]["enum"])
    assert set(get_args(Language)) == set(defs["Language"]["enum"])
    assert set(get_args(RegionKind)) == set(defs["RegionKind"]["enum"])


def test_every_registered_visual_is_in_the_contract_and_has_a_schema() -> None:
    for name in build_visual_registry():
        assert name in VISUAL_TYPES
        assert (CONTRACTS / "visuals" / f"{name}.json").is_file()


def test_every_anchor_kind_in_the_contract_has_a_checker() -> None:
    assert build_anchor_registry(90).keys() == {"quote", "cell", "lines", "box"}


def test_config_only_names_known_steps(settings: Settings) -> None:
    known = build_step_registry().keys()
    for profile, steps in settings.pipeline.profiles.items():
        assert set(steps) <= known, profile


def test_every_enabled_visual_has_its_prompt(settings: Settings) -> None:
    from tujie_agent.pipeline.prompts import PromptLibrary

    prompts, visuals = PromptLibrary(), build_visual_registry()
    for name in settings.visuals.enabled:
        assert prompts.has(visuals.get(name).prompt_file), name
    for name in ("system.v1.md", "router.v1.md", "narrator.v1.md", "formula_reader.v1.md"):
        assert prompts.has(name), name


def test_both_profiles_build(settings: Settings) -> None:
    from tests.conftest import offline_container

    for profile in settings.pipeline.profiles:
        changed = settings.model_copy(update={"pipeline": settings.pipeline.with_profile(profile)})
        container, _ = offline_container(changed)
        assert container.orchestrator.step_names == settings.pipeline.profiles[profile]


def test_enabling_an_unbuilt_visual_fails_fast(settings: Settings) -> None:
    bad = settings.model_copy(
        update={"visuals": settings.visuals.model_copy(update={"enabled": ["flow", "hologram"]})}
    )
    with pytest.raises(ConfigError):
        build_container(bad)


def test_text_card_cannot_be_disabled(settings: Settings) -> None:
    bad = settings.model_copy(
        update={"visuals": settings.visuals.model_copy(update={"enabled": ["flow"]})}
    )
    with pytest.raises(ConfigError):
        build_container(bad)


def test_roles_come_from_the_chosen_model_set(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    from tujie_agent.config import AGENT_DIR, load_settings

    assert settings.models == "gpt"  # the default: GPT-4.1 through OpenDev
    assert settings.roles["filler"][0].provider == "opendev_openai"
    monkeypatch.setenv("TUJIE_MODELS", "glm")
    glm = load_settings(AGENT_DIR / "config.yaml")
    assert {c.provider for chain in glm.roles.values() for c in chain} == {"zhipu"}
    monkeypatch.setenv("TUJIE_MODELS", "production")
    production = load_settings(AGENT_DIR / "config.yaml")
    assert production.roles["filler"][0].model == "claude-sonnet-5-5"
    # A set's own limits replace the default ones; the production set keeps the defaults.
    assert glm.timeouts_s["router"] == settings.model_set_timeouts_s["glm"]["router"]
    claude_limits = settings.model_set_timeouts_s["gpt"]
    assert settings.timeouts_s == {**production.timeouts_s, **claude_limits}
    assert production.timeouts_s["router"] == 3
    assert production.timeouts_s["filler"] == glm.timeouts_s["filler"]
    monkeypatch.setenv("TUJIE_MODELS", "nope")
    with pytest.raises(ValueError, match="not in model_sets"):
        load_settings(AGENT_DIR / "config.yaml")


def test_container_env_overrides_host_ocr_and_voice(monkeypatch: pytest.MonkeyPatch) -> None:
    from tujie_agent.config import AGENT_DIR, load_settings

    default = load_settings(AGENT_DIR / "config.yaml")
    assert (default.server.host, default.ocr.engine, default.voice.tts_engine) == (
        "127.0.0.1",
        "windows",
        "windows",
    )
    monkeypatch.setenv("TUJIE_HOST", "0.0.0.0")
    monkeypatch.setenv("TUJIE_OCR_ENGINE", "none")
    monkeypatch.setenv("TUJIE_TTS_ENGINE", "bailian")
    docker = load_settings(AGENT_DIR / "config.yaml")
    assert (docker.server.host, docker.ocr.engine, docker.voice.tts_engine) == (
        "0.0.0.0",
        "none",
        "bailian",
    )
    monkeypatch.setenv("TUJIE_OCR_ENGINE", "tesseract")
    with pytest.raises(ValueError):
        load_settings(AGENT_DIR / "config.yaml")


def test_every_model_set_covers_every_role_and_has_prices(settings: Settings) -> None:
    for name, roles in settings.model_sets.items():
        assert set(roles) == {"router", "filler", "vision", "narrator"}, name
        for chain in roles.values():
            for choice in chain:
                assert choice.provider in settings.providers, (name, choice)
                assert choice.model in settings.prices_cny_per_million, (name, choice.model)


def test_zhipu_model_in_env_replaces_the_marked_glm_models(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from tujie_agent.config import AGENT_DIR, load_settings

    monkeypatch.setenv("ZHIPU_MODEL", "glm-test-model")
    monkeypatch.setenv("TUJIE_MODELS", "glm")
    roles = load_settings(AGENT_DIR / "config.yaml").roles
    assert roles["router"][0].model == "glm-test-model"
    assert roles["narrator"][0].model == "glm-test-model"
    assert [c.model for c in roles["filler"]] == ["glm-test-model", "glm-4-flash"]
    assert roles["vision"][0].model == "glm-4v-flash"


def test_zhipu_base_url_in_env_overrides_the_default(
    settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    from tujie_agent.container import _provider_url_and_key

    monkeypatch.setenv("ZHIPU_API_KEY", "k")
    assert _provider_url_and_key(settings, "zhipu")[0] == "https://open.bigmodel.cn/api/paas/v4"
    monkeypatch.setenv("ZHIPU_BASE_URL", "https://example.test/v4")
    assert _provider_url_and_key(settings, "zhipu")[0] == "https://example.test/v4"
