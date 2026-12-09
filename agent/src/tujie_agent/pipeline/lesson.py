"""The narrator's lesson (hook, analogy) and motion cues, checked against the drawing.

The model only proposes; what reaches the app is valid by construction. An invalid cue is fixed
when its intent is clear (a reversed arrow, a flow with no arrow becomes a focus on both ends)
and dropped otherwise (absent motion means the element is simply drawn in). Nothing here
raises: a bad cue never costs the explanation.
"""

from __future__ import annotations

import re
from typing import get_args

from tujie_agent.contracts import Element, Lesson, Motion, QuoteAnchor, Spec
from tujie_agent.pipeline.words import is_cjk

ACTIONS: frozenset[str] = frozenset(get_args(Motion.model_fields["action"].annotation))
MAX_TARGETS = 3
LABEL_MAX_WORDS = 6
LABEL_MAX_CJK = 12
HOOK_MAX_WORDS, HOOK_MAX_CJK = 24, 45
"""About 1.5 times the asked length (16 words, 30 characters): a longer hook is cut."""
ANALOGY_MAX_WORDS, ANALOGY_MAX_CJK = 30, 60
_DIGIT = re.compile(r"\d")
_SENTENCE_END = re.compile(r"(?<=[.!?。！？])\s*")


def spec_edges(spec: Spec) -> set[tuple[str, str]]:
    """The drawn arrows: every (source, target) pair of element ids the body joins (a flow's
    or a concept map's edges)."""
    ids = {e.id for e in spec.elements}
    edges: set[tuple[str, str]] = set()

    def visit(value: object) -> None:
        if isinstance(value, dict):
            pair = (value.get("source"), value.get("target"))
            if all(isinstance(end, str) and end in ids for end in pair):
                edges.add((str(pair[0]), str(pair[1])))
            for item in value.values():
                visit(item)
        elif isinstance(value, list):
            for item in value:
                visit(item)

    visit(spec.body)
    return edges


def fits(text: str, max_words: int, max_cjk: int) -> bool:
    text = text.strip()
    if is_cjk(text):
        return len(text) <= max_cjk
    return len(text.split()) <= max_words


def _cut(text: str, max_words: int, max_cjk: int) -> str:
    """Text within the limit: its first sentence if that fits, else cut at the limit."""
    text = " ".join(text.split())
    if fits(text, max_words, max_cjk):
        return text
    first = _SENTENCE_END.split(text, maxsplit=1)[0].strip()
    if first and fits(first, max_words, max_cjk):
        return first
    if is_cjk(text):
        return text[: max_cjk - 1] + "…"
    return " ".join(text.split(" ")[:max_words]).rstrip(",;:") + "…"


def clean_lesson(raw: object) -> Lesson | None:
    """The lesson the narrator wrote, within its lengths; None without a hook."""
    if not isinstance(raw, dict):
        return None
    hook = raw.get("hook")
    if not isinstance(hook, str) or not hook.strip():
        return None
    analogy = raw.get("analogy")
    analogy_text = analogy.strip() if isinstance(analogy, str) else ""
    return Lesson(
        hook=_cut(hook, HOOK_MAX_WORDS, HOOK_MAX_CJK),
        analogy=_cut(analogy_text, ANALOGY_MAX_WORDS, ANALOGY_MAX_CJK) if analogy_text else None,
    )


def has_number(element: Element, read: str) -> bool:
    """The element shows a number: in its label, its source words or its anchor."""
    anchor = element.anchor
    texts = [element.label, read]
    if anchor is not None:
        texts.append(str(getattr(anchor, "value", "") or ""))
        if isinstance(anchor, QuoteAnchor):
            texts.append(anchor.quote)
    return any(_DIGIT.search(t) for t in texts)


def clean_motion(
    raw: object,
    spec: Spec,
    reads: dict[str, str],
    edges: set[tuple[str, str]] | None = None,
) -> Motion | None:
    """A motion cue that the app can play on this drawing, or None (the element is drawn in).

    - the action is one of the contract's; unknown targets are dropped, at most 3 are kept;
    - flow: two targets; when the drawing has arrows they must share one (a reversed pair is
      turned round; a pair with no arrow becomes a focus on both);
    - transform and compare: two or more targets, else a focus;
    - callout: a label within 6 words (12 Chinese characters), else a focus;
    - count: the first target shows a number, else a focus;
    - trace: only on a figure, else a focus;
    - a label is kept only for callout and compare, and only within its length.
    """
    if not isinstance(raw, dict):
        return None
    action = raw.get("action")
    if action not in ACTIONS:
        return None
    by_id = {e.id: e for e in spec.elements}
    targets: list[str] = []
    for target in raw.get("targets") or []:
        if isinstance(target, str) and target in by_id and target not in targets:
            targets.append(target)
    targets = targets[:MAX_TARGETS]
    if not targets:
        return None
    label_raw = raw.get("label")
    label = " ".join(label_raw.split()) if isinstance(label_raw, str) else ""
    label_ok = bool(label) and fits(label, LABEL_MAX_WORDS, LABEL_MAX_CJK)
    edges = spec_edges(spec) if edges is None else edges

    def focus() -> Motion:
        return Motion(action="focus", targets=targets)

    if action == "flow":
        if len(targets) < 2:
            return focus()
        pair = (targets[0], targets[1])
        if edges and pair not in edges:
            if (pair[1], pair[0]) in edges:
                pair = (pair[1], pair[0])
            else:
                targets = list(pair)
                return focus()
        return Motion(action="flow", targets=list(pair))
    if action in ("transform", "compare") and len(targets) < 2:
        return focus()
    if action == "transform":
        return Motion(action="transform", targets=targets[:2])
    if action == "compare":
        return Motion(action="compare", targets=targets, label=label if label_ok else None)
    if action == "callout":
        if not label_ok:
            return focus()
        return Motion(action="callout", targets=targets[:1], label=label)
    if action == "count":
        first = targets[0]
        if not has_number(by_id[first], reads.get(first, "")):
            return focus()
        return Motion(action="count", targets=[first])
    if action == "trace" and spec.type != "figure":
        return focus()
    return Motion.model_validate({"action": action, "targets": targets})
