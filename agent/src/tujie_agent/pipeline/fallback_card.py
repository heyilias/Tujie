"""The safe fallback: a text card built from the Source
itself, with no model call, so it works when models are slow or down. Every point quotes the
source exactly, so it is always grounded."""

from __future__ import annotations

import re

from tujie_agent.contracts import Element, Language, QuoteAnchor, Source, Spec
from tujie_agent.pipeline.context import RequestContext
from tujie_agent.pipeline.steps.check import SpecChecker

MAX_POINTS = 4
LABEL_CHARS = 80
_SENTENCE = re.compile(r"[^.!?。！？\n]+[.!?。！？]?")

TITLES: dict[Language, str] = {"zh": "要点", "en": "Key points"}
SUMMARIES: dict[Language, str] = {
    "zh": "无法生成图解，这里列出所选内容的要点。",
    "en": "A drawing could not be made, so here are the key points of the selection.",
}


def key_sentences(text: str) -> list[str]:
    sentences = [m.group().strip() for m in _SENTENCE.finditer(text)]
    useful = [s for s in sentences if len(s) >= 8] or [s for s in sentences if len(s) >= 3]
    return useful[:MAX_POINTS]


def build_text_card(source: Source, language: Language) -> Spec | None:
    # A formula's OCR text is not shown: OCR cannot read maths ("xW1 + b1" came out as
    # ":rVV1 -F bl", Dec 11). Without any other text there is no card (the plain failure, with
    # Try again, says more than garbled symbols).
    formulas = [r.text for r in source.regions if r.kind == "formula" and r.text]
    points = [p for p in key_sentences(source.text) if not any(p in f for f in formulas)]
    if not points:
        return None
    elements = [
        Element(
            id=f"e{n}",
            label=point if len(point) <= LABEL_CHARS else point[: LABEL_CHARS - 1] + "…",
            kind="source",
            anchor=QuoteAnchor(quote=point[:200]),
        )
        for n, point in enumerate(points, start=1)
    ]
    return Spec(
        version=1,
        type="text_card",
        language=language,
        title=TITLES[language],
        summary=SUMMARIES[language],
        elements=elements,
        glossary=[],
        body={"points": [e.id for e in elements]},
    )


class TextCardFallback:
    """Called by the orchestrator when the fallback policy says 'text_card'."""

    def __init__(self, checker: SpecChecker) -> None:
        self._checker = checker

    def apply(self, ctx: RequestContext) -> bool:
        if ctx.source is None:
            return False
        card = build_text_card(ctx.source, ctx.language)
        if card is None:
            return False
        result = self._checker.check(card, ctx.source, ctx.ocr_lines)
        ctx.spec, ctx.grounding, ctx.problems = card, result.grounding, result.problems
        ctx.fallback_used = "text_card"
        return not result.problems
