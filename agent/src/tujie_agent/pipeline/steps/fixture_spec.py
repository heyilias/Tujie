from __future__ import annotations

import json
from pathlib import Path

from tujie_agent.anchors.normalize import normalize
from tujie_agent.contracts import PROTOCOL_VERSION, RoutedEvent, Spec
from tujie_agent.pipeline.context import RequestContext, Route
from tujie_agent.pipeline.errors import ConfigError
from tujie_agent.pipeline.events import EventBus


def _fixture_specs(fixtures_dir: Path | None) -> dict[str, Spec]:
    """Normalised fixture source text -> its spec (contracts/fixtures/pairs.json)."""
    if fixtures_dir is None or not (fixtures_dir / "pairs.json").is_file():
        return {}
    pairs = json.loads((fixtures_dir / "pairs.json").read_text(encoding="utf-8"))["pairs"]
    found: dict[str, Spec] = {}
    for spec_name, source_name in pairs.items():
        source = json.loads((fixtures_dir / "sources" / source_name).read_text(encoding="utf-8"))
        spec = Spec.model_validate_json(
            (fixtures_dir / "specs" / spec_name).read_text(encoding="utf-8")
        )
        found.setdefault(normalize(source["text"]), spec)
    return found


class FixtureSpecStep:
    """Offline stand-in for `route` + `fill` (the `fixture` pipeline profile): no model, no key.

    If the selected text is one of the fixture sources, its paired spec is used (so every visual
    type can be demoed offline); otherwise the configured default spec.
    """

    name = "fixture_spec"

    def __init__(self, path: Path | None, fixtures_dir: Path | None = None) -> None:
        if path is None or not path.is_file():
            raise ConfigError(f"pipeline.fixture_spec points to a missing file: {path}")
        self._spec = Spec.model_validate_json(path.read_text(encoding="utf-8"))
        self._by_text = _fixture_specs(fixtures_dir)

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        text = normalize(ctx.source.text) if ctx.source else ""
        spec = self._by_text.get(text, self._spec)
        ctx.route = Route(visual_type=spec.type, language=spec.language, reason="fixture")
        await bus.publish(
            RoutedEvent(
                event="routed",
                request_id=ctx.request_id,
                protocol_version=PROTOCOL_VERSION,
                visual_type=spec.type,
                language=spec.language,
            )
        )
        ctx.spec = spec.model_copy(deep=True)
