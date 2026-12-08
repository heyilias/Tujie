from __future__ import annotations

import json
from typing import Any

from tujie_agent.contracts import SpecPartialEvent
from tujie_agent.gateway import ModelGateway
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.errors import SpecInvalidError
from tujie_agent.pipeline.events import EventBus
from tujie_agent.pipeline.plugins import VisualType
from tujie_agent.pipeline.prompts import PromptLibrary
from tujie_agent.pipeline.source_view import source_view, spec_view
from tujie_agent.pipeline.spec_json import complete_elements, parse_partial, parse_spec
from tujie_agent.ports.models import Message
from tujie_agent.registry import Registry

LANGUAGE_NAMES = {"zh": "Simplified Chinese (简体中文)", "en": "English"}


def followup_instruction(ctx: RequestContext) -> str | None:
    followup = ctx.followup
    if followup is None or ctx.previous_spec is None:
        return None
    if followup.kind == "example":
        return (
            "Keep every element of previous_spec unchanged (same ids, labels, anchors). Add 1 to 3 "
            "new elements with kind 'added' and no anchor that walk through one concrete worked "
            "example with real numbers or a real case, and reference them from the body where "
            "this visual type allows it. Return the whole spec."
        )
    if followup.kind == "language":
        return (
            f"Rewrite previous_spec in {LANGUAGE_NAMES[ctx.language]}: translate title, summary "
            "and every label. Keep ids, kinds, anchors (quotes stay exact text from the source) "
            "and the body unchanged. Return the whole spec."
        )
    return (
        "Answer the user's question about this source as a spec of the requested type. "
        "previous_spec is what the user saw before; reuse its anchors where they fit."
    )


class FillStep:
    """Strong model, streamed: fills the spec for the routed type. Each time another complete
    element arrives a `spec_partial` is sent, so the drawing grows while the model writes."""

    name = "fill"

    def __init__(
        self,
        gateway: ModelGateway,
        prompts: PromptLibrary,
        visuals: Registry[str, VisualType],
        max_chars: int,
    ) -> None:
        self._gateway = gateway
        self._prompts = prompts
        self._visuals = visuals
        self._max_chars = max_chars

    def messages(self, ctx: RequestContext) -> list[Message]:
        assert ctx.source is not None and ctx.route is not None
        visual = self._visuals.get(ctx.route.visual_type)
        system = (
            self._prompts.text("system.v1.md") + "\n\n" + self._prompts.text(visual.prompt_file)
        )
        for n, (source, spec) in enumerate(self._prompts.examples(visual.name), start=1):
            system += f"\n\n## Worked example {n}\n\nSource:\n{source}\n\nSpec:\n{spec}"
        payload: dict[str, Any] = {
            "visual_type": ctx.route.visual_type,
            "language": ctx.route.language,
            "level": ctx.route.level,
            "main_region": ctx.route.main_region,
            "question": ctx.followup.question if ctx.followup else ctx.request.question,
            "source": source_view(ctx.source, self._max_chars),
        }
        instruction = followup_instruction(ctx)
        if instruction is not None and ctx.previous_spec is not None:
            payload["instruction"] = instruction
            payload["previous_spec"] = spec_view(ctx.previous_spec)
        return [
            Message(role="system", content=system),
            Message(role="user", content=json.dumps(payload, ensure_ascii=False)),
        ]

    async def run(self, ctx: RequestContext, bus: EventBus) -> None:
        if ctx.spec is not None:
            return  # cache hit
        if ctx.source is None or ctx.route is None:
            raise SpecInvalidError("fill ran before ingest and route")
        route = ctx.route
        buffer: list[str] = []
        shown = 0

        async def on_text(chunk: str) -> None:
            nonlocal shown
            buffer.append(chunk)
            partial = parse_partial("".join(buffer))
            if partial is None:
                return
            count = complete_elements(partial)
            if count > shown:
                shown = count
                partial.update(type=route.visual_type, language=route.language)
                await bus.publish(
                    SpecPartialEvent(event="spec_partial", request_id=ctx.request_id, spec=partial)
                )

        completion = await self._gateway.stream("filler", self.messages(ctx), on_text=on_text)
        ctx.record(completion)
        ctx.draft_text = completion.text
        ctx.spec, ctx.problems = parse_spec(completion.text, route.visual_type, route.language)
