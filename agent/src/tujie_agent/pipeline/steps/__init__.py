"""Pipeline steps and the registry the orchestrator is built from.

`pipeline.profiles` in config.yaml lists step names in order; `pipeline.profile` picks one:
`live` runs the models, `fixture` replays fixture specs offline (tests and demos).
"""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import TypeVar

from tujie_agent.contracts import RegionKind
from tujie_agent.gateway import ModelGateway
from tujie_agent.pipeline.plugins import AnchorChecker, ContentReader, Step, VisualType
from tujie_agent.pipeline.prompts import PromptLibrary
from tujie_agent.pipeline.steps.cache import CacheLookupStep
from tujie_agent.pipeline.steps.check import CheckStep, SpecChecker
from tujie_agent.pipeline.steps.fill import FillStep
from tujie_agent.pipeline.steps.fixture_spec import FixtureSpecStep
from tujie_agent.pipeline.steps.hook import HookStep
from tujie_agent.pipeline.steps.ingest import IngestStep
from tujie_agent.pipeline.steps.narrate import NarrateStep
from tujie_agent.pipeline.steps.publish import PublishStep
from tujie_agent.pipeline.steps.read_formula import ReadFormulaStep
from tujie_agent.pipeline.steps.remember import RememberStep
from tujie_agent.pipeline.steps.repair import RepairStep
from tujie_agent.pipeline.steps.route import RouteStep
from tujie_agent.pipeline.steps.script import ScriptStep
from tujie_agent.ports.ocr import LayoutDetector, OcrEngine
from tujie_agent.ports.storage import AudioRepo, CacheRepo, GlossaryRepo
from tujie_agent.ports.voice import TtsEngine
from tujie_agent.registry import Registry

T = TypeVar("T")


@dataclass(frozen=True)
class StepDeps:
    readers: Registry[RegionKind, ContentReader]
    anchors: Registry[str, AnchorChecker]
    visuals: Registry[str, VisualType]
    enabled_visuals: frozenset[str]
    max_ungrounded_ratio: float
    fixture_spec_path: Path | None
    source_chars: int = 1500
    fixtures_dir: Path | None = None
    gateway: ModelGateway | None = None
    prompts: PromptLibrary | None = None
    ocr: OcrEngine | None = None
    layout: LayoutDetector | None = None
    tts: TtsEngine | None = None
    audio: AudioRepo | None = None
    glossary: GlossaryRepo | None = None
    cache: CacheRepo | None = None
    tts_cny_per_10k_chars: float = 0.0
    repair_budget_s: float = 20.0
    second_repair_budget_s: float = 30.0
    skip_router_for: frozenset[str] = frozenset()
    router_budget_s: float | None = None
    crop_to_filler: bool = False
    """The filler's first model can see images: it is sent the selection's picture too."""
    filler_chooses_type: bool = False
    """A text selection skips the router: the filler chooses the type as it writes the spec."""
    narration_in_fill: bool = False
    """The filler also writes the narration, after the spec, in the same reply."""
    hook_sees_images: bool = False
    """The narrator's first model can see images: the opening of a figure, table or formula is
    written from its picture too."""
    table_tour: bool = False
    """A screenshot of a table becomes a figure region, toured on the table (read from the
    picture by the filler)."""

    @property
    def checker(self) -> SpecChecker:
        return SpecChecker(self.visuals, self.anchors, self.max_ungrounded_ratio)

    def need(self, value: T | None, what: str) -> T:
        if value is None:
            raise ValueError(f"this step needs {what}; build steps through container.py")
        return value

    def fill(self) -> FillStep:
        return FillStep(
            self.need(self.gateway, "a gateway"),
            self.need(self.prompts, "prompts"),
            self.visuals,
            self.source_chars,
            sees_images=self.crop_to_filler,
            narrates=self.narration_in_fill,
        )


StepFactory = Callable[[StepDeps], Step]


def build_step_registry() -> Registry[str, StepFactory]:
    registry: Registry[str, StepFactory] = Registry("steps")
    registry.register(
        "ingest",
        lambda d: IngestStep(
            d.readers, d.ocr, d.layout, d.source_chars, tables_as_figures=d.table_tour
        ),
    )
    registry.register(
        "hook",
        lambda d: HookStep(d.gateway, d.prompts, d.tts, d.audio, sees_images=d.hook_sees_images),
    )
    registry.register(
        "read_formula",
        lambda d: ReadFormulaStep(
            d.need(d.gateway, "a gateway"),
            d.need(d.prompts, "prompts"),
            d.source_chars,
            filler_sees_crop=d.crop_to_filler,
        ),
    )
    registry.register(
        "route",
        lambda d: RouteStep(
            d.need(d.gateway, "a gateway"),
            d.need(d.prompts, "prompts"),
            d.visuals,
            d.enabled_visuals,
            d.need(d.glossary, "a glossary repo"),
            d.source_chars,
            d.skip_router_for,
            d.router_budget_s,
            filler_chooses_type=d.filler_chooses_type,
        ),
    )
    registry.register("cache", lambda d: CacheLookupStep(d.need(d.cache, "a cache repo")))
    registry.register("fill", lambda d: d.fill())
    registry.register(
        "fixture_spec", lambda d: FixtureSpecStep(d.fixture_spec_path, d.fixtures_dir)
    )
    registry.register("check", lambda d: CheckStep(d.checker))
    registry.register(
        "repair",
        lambda d: RepairStep(
            d.need(d.gateway, "a gateway"),
            d.fill(),
            d.checker,
            d.repair_budget_s,
            d.second_repair_budget_s,
        ),
    )
    registry.register("publish", lambda d: PublishStep())
    registry.register("script", lambda d: ScriptStep(d.gateway, d.prompts))
    registry.register(
        "narrate",
        lambda d: NarrateStep(
            d.need(d.gateway, "a gateway"),
            d.need(d.prompts, "prompts"),
            d.tts,
            d.need(d.audio, "an audio repo"),
            d.tts_cny_per_10k_chars,
        ),
    )
    registry.register(
        "remember",
        lambda d: RememberStep(
            d.need(d.glossary, "a glossary repo"), d.need(d.cache, "a cache repo")
        ),
    )
    return registry


__all__ = ["SpecChecker", "StepDeps", "StepFactory", "build_step_registry"]
