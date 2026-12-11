"""Understanding what grad students select: the Claude model set, the picture sent to models that
can see, box anchors on figures, figure routing, the answer's language and the v2 prompts."""

from __future__ import annotations

import base64
import json
from typing import Any

import pytest

from tests.conftest import FIXTURES, offline_container, read_json
from tujie_agent.adapters.models import FakeModelClient, TextOnlyClient, with_capabilities
from tujie_agent.adapters.models.capabilities import NO_IMAGE_NOTE
from tujie_agent.adapters.ocr import FakeLayoutDetector, FakeOcrEngine
from tujie_agent.anchors import anchor_kind, build_anchor_registry
from tujie_agent.config import AGENT_DIR, Settings
from tujie_agent.container import Adapters, Container
from tujie_agent.contracts import (
    BoxAnchor,
    ErrorEvent,
    ExplainRequest,
    QuoteAnchor,
    Region,
    RoutedEvent,
    Source,
    SpecFinalEvent,
)
from tujie_agent.language import detect_language
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.events import EventBus, EventRecorder
from tujie_agent.pipeline.prompts import PromptLibrary, prompt_name
from tujie_agent.pipeline.steps.ingest import looks_like_figure
from tujie_agent.pipeline.steps.route import answer_language, main_region
from tujie_agent.ports.models import Message
from tujie_agent.ports.ocr import LayoutBlock, OcrLine
from tujie_agent.readers import source_id
from tujie_agent.visuals import build_visual_registry

ANCHORS = build_anchor_registry(90)
VISUALS = build_visual_registry()
FIGURE_SPEC = (FIXTURES / "specs" / "figure_loss_curve.json").read_text(encoding="utf-8")
FIGURE_SOURCE = Source.model_validate(read_json(FIXTURES / "sources" / "loss_curve_figure.json"))
CROP = base64.b64encode(b"png-of-the-figure").decode()
CAPTION = (
    "Figure 2: Validation loss during training. The Transformer reaches a lower loss than the "
    "LSTM baseline in fewer steps."
)
SCRIPT = json.dumps({"segments": [{"element_id": "e1", "say": "Up is worse.", "note": "loss ↓"}]})


def _figure_adapters() -> Adapters:
    """A 640 x 480 selection: a line chart (labels only) above its caption."""
    lines = [
        OcrLine("Validation loss", (10, 20, 120, 40)),
        OcrLine("Transformer", (450, 60, 540, 80)),
        OcrLine("LSTM", (450, 90, 500, 110)),
        OcrLine("Training steps (k)", (250, 390, 400, 410)),
        OcrLine(CAPTION, (5, 430, 635, 470)),
    ]
    blocks = [LayoutBlock("figure", (0, 0, 640, 420)), LayoutBlock("text", (0, 425, 640, 480))]
    return Adapters(ocr=FakeOcrEngine(lines), layout=FakeLayoutDetector(blocks))


def _figure_request() -> ExplainRequest:
    return ExplainRequest(screen_rect=[300, 150, 940, 630], crop_png_base64=CROP)


async def _run(container: Container, request: ExplainRequest) -> tuple[EventRecorder, Any]:
    bus, recorder = EventBus(), EventRecorder()
    bus.subscribe(recorder)
    ctx = RequestContext(request_id="v1", request=request)
    await container.orchestrator.run(ctx, bus)
    return recorder, ctx


def _final(recorder: EventRecorder) -> SpecFinalEvent:
    return next(e for e in recorder.events if isinstance(e, SpecFinalEvent))


# --- the Claude model set -----------------------------------------------------------------


def test_gpt_4_1_through_opendev_is_the_default_model_set(claude_settings: Settings) -> None:
    assert claude_settings.models == "gpt"
    assert claude_settings.default_language == "en"
    for role in ("router", "filler", "vision", "narrator"):
        first = claude_settings.roles[role][0]
        assert (first.provider, first.model) == ("opendev_openai", "gpt-4.1"), role
        # Each role falls back to the GLM / Qwen models when OpenDev is down.
        assert {c.provider for c in claude_settings.roles[role][1:]} & {"zhipu", "bailian"}
    assert claude_settings.roles["filler"][0].vision
    assert claude_settings.roles["filler"][1].vision  # GPT-4.1 (same OpenDev key) sees the crop
    assert all(c.vision for c in claude_settings.roles["vision"])
    # Only the OpenDev models see the picture; the GLM / Qwen text models get the text alone.
    sees = ("opendev", "opendev_openai")
    assert not any(c.vision for c in claude_settings.roles["filler"] if c.provider not in sees)


def test_gemini_then_claude_back_up_gpt_4_1_in_every_role(claude_settings: Settings) -> None:
    # Dec 11 2026: OpenDev failed every long Claude request (502) while GPT-4.1 on the same key
    # answered, so GPT-4.1 leads, Gemini 3 Flash (another vendor) is next, and Claude stays in
    # the chain for when the proxy recovers.
    for role in ("router", "filler", "vision", "narrator"):
        chain = claude_settings.roles[role]
        assert chain[1].model == "gemini-3-flash-preview-nothinking", role
        assert chain[1].vision, role
        assert any(c.model.startswith("claude-") for c in chain), role
    assert claude_settings.providers["opendev_openai"].api == "openai"
    assert claude_settings.providers["opendev"].api == "anthropic"


def test_a_vision_role_model_that_cannot_see_fails_fast() -> None:
    import yaml

    data = yaml.safe_load((AGENT_DIR / "config.yaml").read_text(encoding="utf-8"))
    data["model_sets"]["gpt"]["vision"] = [{"provider": "zhipu", "model": "glm-4-flash"}]
    with pytest.raises(ValueError, match="not marked `vision: true`"):
        Settings.model_validate(data)


async def test_with_no_keys_the_claude_set_still_answers_with_a_text_card(
    claude_settings: Settings, monkeypatch: pytest.MonkeyPatch
) -> None:
    from tujie_agent.container import build_container

    for name in ("OPENDEV_API_KEY", "OPENDEV_BASE_URL", "ZHIPU_API_KEY", "DASHSCOPE_API_KEY"):
        monkeypatch.setenv(name, "")
    container = build_container(claude_settings, adapters=Adapters())  # the real, lazy clients
    text = read_json(FIXTURES / "sources" / "attention_paragraph.json")["text"]
    recorder, _ = await _run(
        container, ExplainRequest(screen_rect=[0, 0, 9, 9], clipboard_text=text)
    )
    assert _final(recorder).spec.type == "text_card"
    assert recorder.events[-1].event == "done"


# --- the picture goes only to models that can see -----------------------------------------


async def test_a_text_only_model_never_receives_the_image() -> None:
    inner = FakeModelClient("text-model", ["ok", "ok"])
    client = with_capabilities(inner, vision=False)
    assert isinstance(client, TextOnlyClient)
    messages = [Message(role="user", content="explain", image_png_base64=CROP)]
    await client.complete(messages, json_output=False, timeout_s=1)
    [sent] = inner.calls[0]
    assert sent.image_png_base64 is None and sent.content.endswith(NO_IMAGE_NOTE)
    async for _ in client.stream(messages, timeout_s=1):
        pass
    assert inner.calls[1][0].image_png_base64 is None
    seeing = FakeModelClient("vision-model", [])
    assert with_capabilities(seeing, vision=True) is seeing


async def test_the_claude_filler_sees_the_figure_and_box_anchors_light_it_up(
    claude_settings: Settings,
) -> None:
    claude = claude_settings.roles["filler"][0].model
    # One Claude model serves the filler and the script writer, in that order: a figure goes
    # straight to the filler as a figure tour (no router call, no choice of type).
    replies = {claude: [FIGURE_SPEC, SCRIPT]}
    container, clients = offline_container(claude_settings, replies, _figure_adapters())
    recorder, ctx = await _run(container, _figure_request())

    fill_call, script_call = clients[claude].calls
    assert all(m.image_png_base64 is None for m in script_call)
    assert "Choosing the visual type yourself" not in fill_call[0].content
    user = fill_call[-1]
    assert user.image_png_base64 == CROP
    assert "640 x 480 pixels" in user.content
    payload = json.loads(user.content.split("\n\n", 1)[1])
    [figure] = [r for r in payload["source"]["regions"] if r["kind"] == "figure"]
    assert figure["box_in_image"] == [0, 0, 640, 420]
    assert "Validation loss" in figure["labels"]

    final = _final(recorder)
    assert final.spec.type == "figure"
    assert all(g.ok for g in final.grounding), final.grounding
    boxes = {g.element_id: g.model_dump()["boxes"] for g in final.grounding}
    assert boxes["e3"] == [[390, 220, 910, 490]]  # crop pixels → screen pixels
    assert ctx.source.regions[0].kind == "figure"


async def test_a_text_only_fallback_filler_gets_the_request_without_the_image(
    claude_settings: Settings,
) -> None:
    text_only = next(c for c in claude_settings.roles["filler"] if not c.vision).model
    container, clients = offline_container(
        claude_settings, {text_only: [FIGURE_SPEC]}, _figure_adapters()
    )
    recorder, _ = await _run(container, _figure_request())
    seeing = [c.model for c in claude_settings.roles["filler"] if c.vision]
    for model in seeing:  # each Claude link was tried first, with the picture
        assert any(m.image_png_base64 == CROP for call in clients[model].calls for m in call)
    sent = clients[text_only].calls[0][-1]
    assert sent.image_png_base64 is None and NO_IMAGE_NOTE in sent.content
    assert _routed(recorder).visual_type == "figure"  # router down: a figure's default


def _routed(recorder: EventRecorder) -> RoutedEvent:
    return next(e for e in recorder.events if isinstance(e, RoutedEvent))


async def test_a_filler_that_cannot_see_gets_no_image_at_all(live_settings: Settings) -> None:
    assert not live_settings.roles["filler"][0].vision  # the glm test set
    spec = (FIXTURES / "specs" / "flow_attention.json").read_text(encoding="utf-8")
    route = json.dumps({"visual_type": "flow", "main_region": "r1"})
    filler = live_settings.roles["filler"][0].model
    router = live_settings.roles["router"][0].model
    container, clients = offline_container(live_settings, {router: [route], filler: [spec]})
    text = read_json(FIXTURES / "sources" / "attention_paragraph.json")["text"]
    request = ExplainRequest(
        screen_rect=[0, 0, 800, 200], clipboard_text=text, crop_png_base64=CROP
    )
    await _run(container, request)
    sent = clients[filler].calls[0][-1]
    assert sent.image_png_base64 is None and "attached image" not in sent.content


async def test_a_figure_without_text_needs_a_filler_that_can_see(live_settings: Settings) -> None:
    adapters = Adapters(ocr=FakeOcrEngine([]))  # a diagram with no words, no layout model
    container, _ = offline_container(live_settings, {}, adapters)
    recorder, _ = await _run(
        container, ExplainRequest(screen_rect=[0, 0, 500, 400], crop_png_base64=CROP)
    )
    last = recorder.events[-1]
    assert isinstance(last, ErrorEvent) and last.code == "unsupported_content"


# --- box anchors ----------------------------------------------------------------------------


def _box(box: list[int], source: Source = FIGURE_SOURCE) -> Any:
    return ANCHORS.get("box").check("e1", BoxAnchor(box=box), source)


def test_a_box_on_the_figure_is_grounded_in_screen_pixels() -> None:
    assert anchor_kind(BoxAnchor(box=[1, 2, 3, 4])) == "box"
    result = _box([90, 70, 610, 340])
    assert result.ok and result.model_dump()["boxes"] == [[390, 220, 910, 490]]


@pytest.mark.parametrize(
    ("box", "reason"),
    [
        ([100, 100, 100, 200], "degenerate"),
        ([300, 200, 100, 250], "degenerate"),
        ([100, 100, 102, 300], "degenerate"),
        ([-5, 10, 200, 200], "outside"),
        ([100, 100, 700, 300], "outside"),
        ([100, 430, 600, 470], "not on a figure"),  # the caption, which is text
    ],
)
def test_a_bad_box_is_rejected(box: list[int], reason: str) -> None:
    result = _box(box)
    assert not result.ok and reason in (result.reason or "")


def test_a_box_is_never_grounded_on_plain_text(attention_source: Source) -> None:
    assert not _box([0, 0, 50, 50], attention_source).ok  # clipboard text
    ocr_text = attention_source.model_copy(update={"origin": "ocr"})
    result = _box([0, 0, 50, 50], ocr_text)  # a picture of a paragraph: no figure region
    assert not result.ok and "text-only" in (result.reason or "")


def test_the_figure_visual_checks_its_callouts() -> None:
    from tujie_agent.contracts import Spec

    visual = VISUALS.get("figure")
    spec = Spec.model_validate_json(FIGURE_SPEC)
    assert visual.validate_body(spec, FIGURE_SOURCE) == []
    body = {**spec.body, "region": "r2", "takeaway": "e1"}
    body["callouts"] = [*body["callouts"], {"element_id": "e9"}, body["callouts"][0]]
    problems = visual.validate_body(spec.model_copy(update={"body": body}), FIGURE_SOURCE)
    joined = " | ".join(problems)
    assert "unknown element 'e9'" in joined and "listed twice" in joined
    assert "not figure" in joined
    assert "also a callout" not in joined  # drawn once, as the takeaway: not worth a repair
    added = spec.model_copy(
        update={
            "elements": [
                e.model_copy(update={"kind": "added", "anchor": None}) for e in spec.elements
            ]
        }
    )
    assert any("no callout points" in p for p in visual.validate_body(added, FIGURE_SOURCE))


# --- figures in ingest and routing ----------------------------------------------------------


def test_sparse_short_labels_on_a_big_crop_are_a_figure() -> None:
    crop = (0, 0, 800, 600)
    labels = [OcrLine("Accuracy", (10, 10, 90, 30)), OcrLine("Epoch", (300, 560, 360, 580))]
    paragraph = [
        OcrLine("Photosynthesis happens in two stages. In the light reactions,", (5, 5, 790, 35)),
        OcrLine("chlorophyll absorbs light and splits water, releasing oxygen.", (5, 45, 790, 75)),
    ]
    assert looks_like_figure(labels, crop)
    assert looks_like_figure([], crop)
    assert not looks_like_figure(paragraph, crop)
    assert not looks_like_figure([OcrLine("E = mc2", (0, 0, 120, 40))], (0, 0, 130, 45))


async def test_without_a_layout_model_a_chart_crop_becomes_a_figure_region(
    live_settings: Settings,
) -> None:
    lines = [OcrLine("Accuracy", (10, 10, 90, 30)), OcrLine("Epoch", (300, 560, 360, 580))]
    container, _ = offline_container(live_settings, {}, Adapters(ocr=FakeOcrEngine(lines)))
    request = ExplainRequest(screen_rect=[100, 100, 900, 700], crop_png_base64=CROP)
    recorder, ctx = await _run(container, request)
    [figure] = ctx.source.regions
    assert (figure.kind, figure.text, figure.box) == (
        "figure",
        "Accuracy Epoch",
        [100, 100, 900, 700],
    )
    assert _routed(recorder).visual_type == "figure"


def test_the_main_region_is_the_figure_not_its_caption() -> None:
    assert main_region(FIGURE_SOURCE, None) == "r1"
    assert main_region(FIGURE_SOURCE, "r2") == "r2"  # the router may choose the caption


async def test_the_router_may_pick_a_text_card_for_a_figure_but_not_a_flow(
    live_settings: Settings,
) -> None:
    router = live_settings.roles["router"][0].model
    for chosen, expected in (("text_card", "text_card"), ("flow", "figure")):
        reply = json.dumps({"visual_type": chosen, "main_region": "r1"})
        container, _ = offline_container(live_settings, {router: [reply]}, _figure_adapters())
        recorder, _ = await _run(container, _figure_request())
        assert _routed(recorder).visual_type == expected, chosen


def test_two_figures_with_the_same_labels_are_different_sources() -> None:
    regions = [Region(id="r1", kind="figure", box=[0, 0, 9, 9], text="Loss")]
    text_regions = [Region(id="r1", kind="text", box=[0, 0, 9, 9], text="Loss")]
    assert source_id("Loss", regions, "aaaa") != source_id("Loss", regions, "bbbb")
    assert source_id("Loss", text_regions, "aaaa") == source_id("Loss", text_regions, "bbbb")


# --- language: English by default, the question's language otherwise -----------------------


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Why divide by sqrt(d_k)?", "en"),
        ("为什么要除以 √d_k？", "zh"),
        ("什么是 self-attention?", "zh"),  # a Chinese question full of English terms
        ("这里的 softmax temperature 和 label smoothing 有什么关系", "zh"),
        ("What does the LSTM baseline show here?", "en"),
        ("1234 + 5", "en"),
    ],
)
def test_the_answer_follows_the_question_language(text: str, expected: str) -> None:
    assert detect_language(text) == expected


def test_no_question_means_english_unless_the_user_switched() -> None:
    request = ExplainRequest(screen_rect=[0, 0, 1, 1], clipboard_text="x")
    assert answer_language(RequestContext(request_id="a", request=request)) == "en"
    asked = request.model_copy(update={"question": "这个图说明了什么？"})
    assert answer_language(RequestContext(request_id="a", request=asked)) == "zh"
    switched = asked.model_copy(update={"language_override": "en"})
    assert answer_language(RequestContext(request_id="a", request=switched)) == "en"


# --- the v2 prompts -------------------------------------------------------------------------


def test_config_serves_the_v3_prompts(claude_settings: Settings) -> None:
    prompts = PromptLibrary(
        version=claude_settings.prompts.version, pinned=claude_settings.prompts.pinned
    )
    assert claude_settings.prompts.version == "v3"
    for name in ("system.v1.md", "script.v1.md"):
        assert prompts.file_for(name) == name.replace("v1", "v3")
        assert "(v3)" in prompts.text(name).splitlines()[0]
    # Not changed in v3: pinned to v2 (formula_reader has only v1).
    for name in ("router.v1.md", "narrator.v1.md", "choose_type.v1.md"):
        assert prompts.file_for(name) == name.replace("v1", "v2")
    assert prompts.file_for("formula_reader.v1.md") == "formula_reader.v1.md"
    for name in claude_settings.visuals.enabled:
        file = VISUALS.get(name).prompt_file
        assert prompts.file_for(file) == f"{prompt_name(file)}.v3.md"
        assert prompts.has(file), name
    # The v1 and v2 files stay, for the eval to compare against.
    for version in (None, "v2"):
        older = PromptLibrary(version=version)
        assert all(older.has(VISUALS.get(n).prompt_file) for n in claude_settings.visuals.enabled)
    assert PromptLibrary().file_for("system") == "system.v1.md"


def test_the_v2_rules_teach_and_ground() -> None:
    system = PromptLibrary(version="v2").text("system")
    for rule in ("intuition first", "3–7 elements", 'kind: "added"', '{"box": [x1, y1, x2, y2]}'):
        assert rule in system, rule
    script = PromptLibrary(version="v2").text("script")
    assert "Never repeat it" in script and "lightboard" in script


def test_the_v3_prompts_put_the_lesson_and_motions_in_the_narrator() -> None:
    prompts = PromptLibrary(version="v3", pinned={"choose_type": "v2"})
    system = prompts.text("system")
    assert "3–5 beats" in system and "concept names, 2–5 words" in system
    assert 'kind: "added"' in system and '{"box": [x1, y1, x2, y2]}' in system
    script = prompts.text("script")
    for rule in ('"lesson"', "hook", "analogy", "Exactly one sentence", "Never"):
        assert rule in script, rule
    for action in ("flow", "callout", "compare", "count", "trace", "transform", "focus", "show"):
        assert f"`{action}`" in script, action


async def test_the_filler_prompt_uses_v3_and_figure_examples(claude_settings: Settings) -> None:
    claude = claude_settings.roles["filler"][0].model
    replies = {claude: [FIGURE_SPEC, SCRIPT]}  # a figure goes straight to the filler
    container, clients = offline_container(claude_settings, replies, _figure_adapters())
    await _run(container, _figure_request())
    system = clients[claude].calls[0][0].content
    assert "shared rules (v3)" in system and "Visual: figure (v3)" in system
    # Its worked example, compact (one line, no spaces, no null fields), as the filler writes.
    assert "## Worked example 1" in system and '"box":[90,70,610,340]' in system
    example = system.split("## Worked example 1")[1]
    assert '":null' not in example and '"kind":"source"' in example


def test_box_anchors_are_explained_only_in_quote_free_parts() -> None:
    """The figure fixture keeps the grounding rule: labels are quoted, only unlabeled parts are
    boxed, and the takeaway is quoted from the caption."""
    from tujie_agent.contracts import Spec

    spec = Spec.model_validate_json(FIGURE_SPEC)
    kinds = {e.id: anchor_kind(e.anchor) for e in spec.elements if e.anchor is not None}
    assert kinds == {
        "e1": "quote",
        "e2": "quote",
        "e3": "box",
        "e4": "box",
        "e5": "box",
        "e6": "quote",
    }
    takeaway = next(e for e in spec.elements if e.id == spec.body["takeaway"])
    assert isinstance(takeaway.anchor, QuoteAnchor) and takeaway.anchor.quote in CAPTION


def test_the_crop_size_comes_from_the_png_header() -> None:
    from tujie_agent.pipeline.steps.ingest import png_size

    image = (AGENT_DIR / "tests" / "data" / "ocr_code.png").read_bytes()
    assert png_size(image) == (0, 0, 395, 283)
    assert png_size(b"not a png") is None
