from __future__ import annotations

import asyncio
import json
from collections.abc import Collection
from typing import Any, get_args

from tujie_agent.contracts import (
    PROTOCOL_VERSION,
    Language,
    RegionKind,
    RoutedEvent,
    Source,
    VisualTypeName,
)
from tujie_agent.gateway import ModelGateway
from tujie_agent.language import detect_language
from tujie_agent.pipeline.context import RequestContext, Route
from tujie_agent.pipeline.errors import ModelTimeoutError, ModelUnavailableError, SpecInvalidError
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.plugins import VisualType
from tujie_agent.pipeline.prompts import PromptLibrary
from tujie_agent.pipeline.source_view import source_view
from tujie_agent.pipeline.spec_json import extract_object
from tujie_agent.ports.models import Message
from tujie_agent.ports.storage import GlossaryRepo
from tujie_agent.registry import Registry

# The type a region kind gets when the router can't decide.
DEFAULT_TYPE: dict[RegionKind, VisualTypeName] = {
    "table": "table",
    "code": "code_trace",
    "formula": "formula",
    "text": "text_card",
    "figure": "figure",
}
VISUAL_TYPES: tuple[str, ...] = get_args(VisualTypeName)
# Region kinds whose type the filler chooses itself, when `filler_chooses_type` is on.
CHOOSER_KINDS: frozenset[RegionKind] = frozenset({"text", "figure"})
# The types the filler chooses among for prose (a paragraph, an abstract): drawings that move.
# Never a comparison or a table grid for prose; the text card is only the fallback. `formula`
# stays for a displayed equation OCR read as text.
TEXT_CHOICES: tuple[VisualTypeName, ...] = ("flow", "stepper", "concept_map", "timeline", "formula")
# Text around the main region (a caption, a label) that still leaves the choice obvious.
OBVIOUS_EXTRA_CHARS = 120


def answer_language(ctx: RequestContext) -> Language:
    """The manual switch wins; then the question's own language; then the first-run choice."""
    if ctx.followup is not None and ctx.followup.language is not None:
        return ctx.followup.language
    if ctx.request.language_override is not None:
        return ctx.request.language_override
    question = ctx.followup.question if ctx.followup else ctx.request.question
    if question and question.strip():
        return detect_language(question, ctx.default_language)
    return ctx.default_language


def main_region(source: Source, wanted: str | None) -> str | None:
    supported = [r for r in source.regions if r.supported is not False]
    if wanted and any(r.id == wanted for r in supported):
        return wanted
    # The first table / code / formula / figure region is usually what was selected for; else
    # text (a figure's caption is text around the figure).
    for kind in ("table", "code", "formula", "figure", "text"):
        for region in supported:
            if region.kind == kind:
                return region.id
    return None


def _question(ctx: RequestContext) -> str:
    return ((ctx.followup.question if ctx.followup else ctx.request.question) or "").strip()


def obvious_kind(
    ctx: RequestContext, source: Source, region_id: str | None, kinds: Collection[str]
) -> RegionKind | None:
    """The main region's kind when it alone decides the type: it is one of `kinds` (table, code,
    formula), there is no question, and the rest of the selection is at most a caption."""
    main = next((r for r in source.regions if r.id == region_id), None)
    if main is None or main.kind not in kinds or _question(ctx):
        return None
    rest = sum(
        len(r.text or "")
        for r in source.regions
        if r.id != main.id and r.kind != "figure" and r.supported is not False
    )
    return main.kind if rest <= max(OBVIOUS_EXTRA_CHARS, len(main.text or "") // 2) else None


class RouteStep:
    """Small model: picks the visual type and difficulty. Language follows fixed rules.

    No router call when the answer is obvious: a selection that is mostly one table, code or
    formula region (config `routing.skip_router_for`) with no question gets that kind's type.
    Text goes to the router (unless `filler_chooses_type`, below). The router role as a whole
    gets `router_budget_s`, then the
    kind's type is used: `routed` (the app's first sign of progress) never waits long.

    With `filler_chooses_type`, a text or figure selection (a picture crop, a chart) skips the
    router: the filler chooses the type in the same call that writes the spec (one model call
    instead of two).

    Follow-ups: Example and language switch keep the previous type (no router call); a question
    re-routes with the previous spec as context.
    """

    name = "route"

    def __init__(
        self,
        gateway: ModelGateway,
        prompts: PromptLibrary,
        visuals: Registry[str, VisualType],
        enabled: frozenset[str],
        glossary: GlossaryRepo,
        max_chars: int,
        skip_router_for: Collection[str] = (),
        router_budget_s: float | None = None,
        *,
        filler_chooses_type: bool = False,
    ) -> None:
        self._gateway = gateway
        self._prompts = prompts
        self._visuals = visuals
        self._enabled = enabled
        self._glossary = glossary
        self._max_chars = max_chars
        self._skip_kinds = frozenset(skip_router_for)
        self._budget_s = router_budget_s
        self._filler_chooses = filler_chooses_type

    def filler_choices(self, ctx: RequestContext, kind: RegionKind) -> tuple[VisualTypeName, ...]:
        """The types the filler may choose from itself (config `features.filler_chooses_type`):
        a text or figure selection's, on a first request (a follow-up has a previous type to
        keep or re-route from). Empty means: ask the router. Table, code and formula regions
        are decided before this, without a model (`skip_router_for`)."""
        if not self._filler_chooses or kind not in CHOOSER_KINDS or ctx.previous_spec is not None:
            return ()
        wanted = TEXT_CHOICES if kind == "text" else get_args(VisualTypeName)
        choices = tuple(t for t in wanted if self._allowed(t, kind))
        return choices if len(choices) > 1 else ()

    def _allowed(self, visual_type: str, kind: RegionKind) -> bool:
        return (
            visual_type in self._enabled
            and visual_type in self._visuals
            and kind in self._visuals.get(visual_type).accepts
        )

    def _default(self, kind: RegionKind) -> VisualTypeName:
        wanted = DEFAULT_TYPE[kind]
        if self._allowed(wanted, kind):
            return wanted
        if "text_card" not in self._enabled:
            raise SpecInvalidError("text_card must stay enabled: it is the fallback")
        return "text_card"

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        source = ctx.source
        if source is None:
            raise SpecInvalidError("route ran before ingest")
        language = answer_language(ctx)
        region_id = main_region(source, None)
        kind: RegionKind = next((r.kind for r in source.regions if r.id == region_id), "text")

        followup = ctx.followup
        previous = ctx.previous_spec
        obvious = obvious_kind(ctx, source, region_id, self._skip_kinds)
        if previous is not None and followup is not None and followup.kind != "question":
            ctx.route = Route(
                visual_type=previous.type,
                language=language,
                main_region=region_id,
                reason=f"follow-up: {followup.kind}",
            )
        elif obvious is not None and self._allowed(DEFAULT_TYPE[obvious], obvious):
            ctx.route = Route(
                visual_type=DEFAULT_TYPE[obvious],
                language=language,
                main_region=region_id,
                reason=f"{obvious} region, no question",
            )
            ctx.notes.append(f"no router call: a {obvious} region")
        elif (
            kind == "figure"
            and (self._filler_chooses or region_id in ctx.table_figures)
            and previous is None
            and self._allowed("figure", "figure")
        ):
            # A figure is explained on the figure, never as plain text: no router, no choice (the
            # text card stays the fallback for when the filler fails).
            ctx.route = Route(
                visual_type="figure",
                language=language,
                main_region=region_id,
                reason=(
                    "a table: the table tour"
                    if region_id in ctx.table_figures
                    else "a figure region: the figure tour"
                ),
            )
            ctx.notes.append(
                "no router call: a table is toured on the table"
                if region_id in ctx.table_figures
                else "no router call: a figure is explained on the figure"
            )
        elif choices := self.filler_choices(ctx, kind):
            ctx.route = Route(
                visual_type=self._default(kind),
                language=language,
                main_region=region_id,
                reason="the filler chooses the type",
                choices=choices,
            )
            ctx.notes.append("no router call: the filler chooses the type")
            return  # `fill` sends `routed` as soon as the type is in its reply
        else:
            ctx.route = await self._ask_router(ctx, source, language, region_id, kind)

        await bus.publish(
            RoutedEvent(
                event="routed",
                request_id=ctx.request_id,
                protocol_version=PROTOCOL_VERSION,
                visual_type=ctx.route.visual_type,
                language=ctx.route.language,
            )
        )

    async def _ask_router(
        self,
        ctx: RequestContext,
        source: Source,
        language: Language,
        region_id: str | None,
        kind: RegionKind,
    ) -> Route:
        types = sorted(t for t in self._enabled if t in self._visuals)
        payload: dict[str, Any] = {
            "source": source_view(source, self._max_chars),
            "question": ctx.followup.question if ctx.followup else ctx.request.question,
            "enabled_types": {t: sorted(self._visuals.get(t).accepts) for t in types},
            "glossary_terms": [e.en for e in self._glossary.list(source.document_id)][:30],
        }
        if ctx.previous_spec is not None:
            payload["previous_explanation"] = {
                "type": ctx.previous_spec.type,
                "title": ctx.previous_spec.title,
                "summary": ctx.previous_spec.summary,
            }
        messages = [
            Message(role="system", content=self._prompts.text("router.v1.md")),
            Message(role="user", content=json.dumps(payload, ensure_ascii=False)),
        ]
        try:
            completion = await asyncio.wait_for(
                self._gateway.complete("router", messages, json_output=True), self._budget_s
            )
        except (ModelTimeoutError, ModelUnavailableError, TimeoutError) as error:
            code = (
                error.code
                if isinstance(error, ModelTimeoutError | ModelUnavailableError)
                else (f"over the {self._budget_s:g} s budget")
            )
            ctx.notes.append(f"router unavailable ({code}); type from the region kind")
            return Route(
                visual_type=self._default(kind),
                language=language,
                main_region=region_id,
                reason="router unavailable",
            )
        ctx.record(completion)
        try:
            answer = extract_object(completion.text)
        except (ValueError, json.JSONDecodeError):
            answer = {}

        chosen_region = main_region(source, str(answer.get("main_region") or "") or None)
        chosen_kind: RegionKind = next(
            (r.kind for r in source.regions if r.id == chosen_region), kind
        )
        visual_type = str(answer.get("visual_type", ""))
        if visual_type not in VISUAL_TYPES or not self._allowed(visual_type, chosen_kind):
            ctx.notes.append(f"router chose '{visual_type}', not allowed here; using default")
            visual_type = self._default(chosen_kind)
        level = "intro" if answer.get("level") == "intro" else "standard"
        return Route(
            visual_type=visual_type,  # type: ignore[arg-type]  # checked against VISUAL_TYPES
            language=language,
            level=level,
            main_region=chosen_region,
            reason=str(answer.get("reason", ""))[:200],
        )
