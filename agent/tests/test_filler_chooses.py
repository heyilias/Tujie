"""`features.filler_chooses_type`: a text selection skips the router, and the filler chooses the
visual type in the same streamed call that writes the spec (one model call instead of two)."""

from __future__ import annotations

import json
from typing import Any

from tests.conftest import FIXTURES, offline_container, read_json
from tujie_agent.config import Settings
from tujie_agent.container import Container
from tujie_agent.contracts import ExplainRequest, RoutedEvent, SpecFinalEvent, SpecPartialEvent
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus, EventRecorder
from tujie_agent.pipeline.steps.fill import chosen_type

FLOW_SPEC = (FIXTURES / "specs" / "flow_attention.json").read_text(encoding="utf-8")
SCRIPT = json.dumps({"segments": [{"element_id": "e1", "say": "First, scores.", "note": "QK"}]})
TEXT = read_json(FIXTURES / "sources" / "attention_paragraph.json")["text"]
TEXT_CHOICES = ["flow", "formula", "stepper", "concept_map", "timeline", "comparison", "text_card"]


async def _run(container: Container, text: str = TEXT) -> tuple[list[Any], RequestContext]:
    bus, recorder = EventBus(), EventRecorder()
    bus.subscribe(recorder)
    request = ExplainRequest(screen_rect=[0, 0, 800, 200], clipboard_text=text)
    ctx = RequestContext(request_id="choose", request=request)
    await container.orchestrator.run(ctx, bus)
    return recorder.events, ctx


def _claude(settings: Settings) -> str:
    return settings.roles["filler"][0].model


async def test_text_skips_the_router_and_the_filler_chooses(claude_settings: Settings) -> None:
    assert claude_settings.features.filler_chooses_type  # on in config.yaml
    claude = _claude(claude_settings)
    # One Claude model serves every role: its first call is the filler's, not the router's.
    container, clients = offline_container(claude_settings, {claude: [FLOW_SPEC, SCRIPT]})
    events, ctx = await _run(container)

    system, user = clients[claude].calls[0]
    assert "Choosing the visual type yourself" in system.content
    assert (
        "# Visual type `flow`" in system.content and "# Visual type `table`" not in system.content
    )
    payload = json.loads(user.content)
    assert payload["visual_type"] is None and payload["choices"] == TEXT_CHOICES

    routed = [e for e in events if isinstance(e, RoutedEvent)]
    assert [r.visual_type for r in routed] == ["flow"]  # sent once, by fill
    kinds = [e.event for e in events]
    assert kinds.index("routed") < kinds.index("spec_partial")
    partials = [e for e in events if isinstance(e, SpecPartialEvent)]
    assert partials and all(p.spec["type"] == "flow" for p in partials)
    final = next(e for e in events if isinstance(e, SpecFinalEvent))
    assert final.spec.type == "flow"
    assert ctx.route is not None and ctx.route.visual_type == "flow" and not ctx.route.choices
    assert len(clients[claude].calls) == 2  # filler + script: no router call


async def test_a_repeated_selection_is_a_cache_hit_of_the_chosen_type(
    claude_settings: Settings,
) -> None:
    claude = _claude(claude_settings)
    replies = {claude: [FLOW_SPEC, SCRIPT, SCRIPT]}
    container, clients = offline_container(claude_settings, replies)
    await _run(container)
    calls = len(clients[claude].calls)
    events, _ = await _run(container)
    assert [e.visual_type for e in events if isinstance(e, RoutedEvent)] == ["flow"]
    assert next(e for e in events if isinstance(e, SpecFinalEvent)).spec.type == "flow"
    assert not any(
        "Choosing the visual type" in c[0].content for c in clients[claude].calls[calls:]
    )


async def test_with_the_filler_down_routed_still_comes_before_the_text_card(
    claude_settings: Settings,
) -> None:
    container, _ = offline_container(claude_settings, {})  # every model unavailable
    events, _ = await _run(container)
    routed = [e for e in events if isinstance(e, RoutedEvent)]
    assert [r.visual_type for r in routed] == ["text_card"]
    kinds = [e.event for e in events]
    assert kinds.index("routed") < kinds.index("spec_final")
    assert next(e for e in events if isinstance(e, SpecFinalEvent)).spec.type == "text_card"


async def test_the_choosing_prompt_is_byte_stable_across_selections(
    claude_settings: Settings,
) -> None:
    claude = _claude(claude_settings)
    container, clients = offline_container(claude_settings, {claude: [FLOW_SPEC] * 2})
    await _run(container)
    await _run(container, "A different paragraph about how routers pick a visual type.")
    calls = clients[claude].calls
    first, second = [c[0].content for c in calls if "Choosing the visual" in c[0].content]
    assert json.loads(calls[0][1].content)["source"] != json.loads(calls[-1][1].content)["source"]
    assert first == second  # the provider can cache the whole system prompt


def test_the_written_type_is_used_only_if_it_is_a_choice() -> None:
    choices = ("flow", "text_card")
    assert chosen_type('{"type": "flow", "title": "x"}', choices, "text_card") == "flow"
    assert chosen_type('{"type": "table"}', choices, "text_card") == "text_card"
    assert chosen_type("not json", choices, "text_card") == "text_card"


async def test_off_means_the_router_chooses(live_settings: Settings) -> None:
    assert not live_settings.features.filler_chooses_type
    router = live_settings.roles["router"][0].model
    filler = live_settings.roles["filler"][0].model
    route = json.dumps({"visual_type": "flow", "main_region": "r1"})
    container, clients = offline_container(live_settings, {router: [route], filler: [FLOW_SPEC]})
    events, _ = await _run(container)
    assert [e.visual_type for e in events if isinstance(e, RoutedEvent)] == ["flow"]
    assert "Choosing the visual type" not in clients[filler].calls[0][0].content
