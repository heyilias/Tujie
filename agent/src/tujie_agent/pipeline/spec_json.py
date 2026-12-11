"""Reading model replies as JSON: whole (for the final spec) or partial (while streaming).

Models sometimes wrap JSON in ``` fences or add a sentence around it; both are tolerated.
"""

from __future__ import annotations

import json
import re
from typing import Any

from pydantic import ValidationError

from tujie_agent.contracts import Language, Spec, VisualTypeName


def _scan(text: str) -> tuple[str, int | None, list[tuple[int, list[str]]], list[str], bool]:
    """Scans from the first '{'. Returns (text from '{', end of the first complete object or None,
    cut points with the closers each needs, closers still open at the end, inside a string)."""
    start = text.find("{")
    if start < 0:
        return "", None, [], [], False
    s = text[start:]
    stack: list[str] = []
    cuts: list[tuple[int, list[str]]] = []
    in_str = escaped = False
    for i, ch in enumerate(s):
        if in_str:
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == '"':
                in_str = False
            continue
        if ch == '"':
            in_str = True
        elif ch in "{[":
            stack.append("}" if ch == "{" else "]")
            cuts.append((i + 1, list(stack)))
        elif ch in "}]":
            if stack:
                stack.pop()
            if not stack:
                return s, i + 1, cuts, [], False
            cuts.append((i + 1, list(stack)))
        elif ch == ",":
            cuts.append((i, list(stack)))
    return s, None, cuts, stack, in_str


def _close(stack: list[str]) -> str:
    return "".join(reversed(stack))


_HEX4 = re.compile(r"[0-9a-fA-F]{4}")
# LaTeX commands that start like a JSON escape (\\n, \\r, \\t) and are not a line break or a tab.
_LATEX_NRT = re.compile(
    r"(?:nabla|neq|nu|not|ne|newline|rho|right|rangle|rceil|rfloor|rbrace|tau|theta|times|text"
    r"|tilde|top|tanh|tan|tfrac|textbf|textrm|to|triangle)(?![A-Za-z])"
)


def escape_latex(text: str) -> str:
    """A reply that wrote LaTeX into JSON strings without doubling its backslashes (`\\sqrt`,
    `\\beta`), made valid: a backslash that does not start a JSON escape is doubled, and so is
    `\\b` or `\\f` followed by a letter (`\\beta`, `\\frac`), and `\\n`, `\\r`, `\\t` that start a
    known LaTeX command (`\\nabla`, `\\rho`, `\\theta`): LaTeX, not a control character.
    Used only once a reply has failed to parse (Dec 11: GPT-4.1's repair of Adam's formula,
    "Invalid \\escape")."""
    out: list[str] = []
    i = 0
    while i < len(text):
        char = text[i]
        if char == "\\" and i + 1 < len(text):
            following = text[i + 1]
            after = text[i + 2] if i + 2 < len(text) else ""
            if following in '"\\/' or (following == "u" and _HEX4.match(text, i + 2)):
                out.append(text[i : i + 2])
                i += 2
                continue
            if (following in "bf" and not after.isalpha()) or (
                following in "nrt" and not _LATEX_NRT.match(text, i + 1)
            ):
                out.append(text[i : i + 2])
                i += 2
                continue
            out.append("\\\\")
            i += 1
            continue
        out.append(char)
        i += 1
    return "".join(out)


def extract_object(text: str) -> dict[str, Any]:
    """The first complete JSON object in `text`. Raises ValueError if there is none."""
    s, end, _, _, _ = _scan(text)
    if end is None:
        raise ValueError("the reply has no complete JSON object")
    try:
        value = json.loads(s[:end])
    except json.JSONDecodeError as error:
        if "escape" not in error.msg:
            raise
        value = json.loads(escape_latex(s[:end]))
    if not isinstance(value, dict):
        raise ValueError("the reply is not a JSON object")
    return value


def parse_partial(text: str) -> dict[str, Any] | None:
    """The object as far as it has arrived: incomplete values are cut back to the last complete
    one and the open brackets closed. None if nothing usable has arrived yet."""
    s, end, cuts, stack, in_str = _scan(text)
    if not s:
        return None
    if end is not None:
        attempts = [s[:end]]
    else:
        attempts = [s[:index] + _close(closers) for index, closers in reversed(cuts[-30:])]
        attempts.append(s + ('"' if in_str else "") + _close(stack))
    for attempt in attempts:
        try:
            value = json.loads(attempt)
        except json.JSONDecodeError:
            continue
        if isinstance(value, dict):
            return value
    return None


def complete_elements(partial: dict[str, Any]) -> int:
    elements = partial.get("elements")
    if not isinstance(elements, list):
        return 0
    return sum(1 for e in elements if isinstance(e, dict) and {"id", "label", "kind"} <= e.keys())


FIGURE_ROLES = {"axis", "legend", "series", "panel", "region", "label", "trend", "other"}
EDGE_KEYS = {"from": "source", "to": "target"}
# The small constant that keeps a division safe (Adam's epsilon), written as a name but not made
# a slider: it is its usual value. Dec 11: GPT-4.1 left `epsilon` undeclared; the repair made it a
# fifth variable (four at most) and the whole formula became a text card.
EPSILONS = frozenset({"epsilon", "eps"})
EPSILON_VALUE = "1e-8"
MAX_FORMULA_VARIABLES = 4  # contracts: a formula has at most four sliders


def fix_formula_sliders(body: dict[str, Any]) -> None:
    """More sliders than a formula may have: the extra variables become their default values in
    the expression (epsilon first, then the last ones; never the plot's x). The maths is the
    same, with fewer knobs. Dec 11: GPT-4.1 gave Adam's update five; the repair call that should
    fix it took ~20 s and failed about half the time."""
    variables = body.get("variables")
    if not isinstance(variables, list) or len(variables) <= MAX_FORMULA_VARIABLES:
        return
    plot = body.get("plot")
    keep = plot.get("x") if isinstance(plot, dict) else None
    while len(variables) > MAX_FORMULA_VARIABLES:
        candidates = [
            v
            for v in variables
            if isinstance(v, dict)
            and isinstance(v.get("symbol"), str)
            and isinstance(v.get("default"), (int, float))
            and v.get("symbol") != keep
        ]
        if not candidates:
            return
        eps = [v for v in candidates if v["symbol"] in EPSILONS]
        drop = eps[0] if eps else candidates[-1]
        value = repr(float(drop["default"]))
        body["expression"] = re.sub(rf"\b{re.escape(drop['symbol'])}\b", value, body["expression"])
        variables.remove(drop)


def tidy_body(visual_type: str, body: dict[str, Any]) -> dict[str, Any]:
    """Slips a model makes in the body's shape and that have one obvious meaning, put right
    without a repair call (~20 s): a figure callout's role outside the list ("block", "step") is
    "other"; a figure callout's spoken line (`say`, which belongs to the narration script, written
    by its own step) is dropped, as GPT-4.1 adds it; an edge or loop written {"from", "to"} is
    {"source", "target"}; a formula's undeclared epsilon is 1e-8. Anything else is left for the
    checker."""
    if visual_type == "figure":
        for callout in body.get("callouts") or []:
            if isinstance(callout, dict):
                if callout.get("role") not in FIGURE_ROLES | {None}:
                    callout["role"] = "other"
                callout.pop("say", None)
    if visual_type == "comparison":
        # A comparison's cells are text; a model may write a number (Dec 11 eval: 82 for "82%").
        for dimension in body.get("dimensions") or []:
            if isinstance(dimension, dict) and isinstance(dimension.get("values"), list):
                dimension["values"] = [
                    str(v) if isinstance(v, (int, float)) and not isinstance(v, bool) else v
                    for v in dimension["values"]
                ]
    if visual_type == "formula" and isinstance(body.get("expression"), str):
        # A transpose mark (k' for k transposed): of a single number it is the number itself, and
        # it does not parse (Dec 11 eval: attention's "q * k' / sqrt(d)").
        body["expression"] = re.sub(r"['’′]", "", body["expression"])
        declared = {v.get("symbol") for v in body.get("variables") or [] if isinstance(v, dict)}
        for name in EPSILONS - declared:
            body["expression"] = re.sub(rf"\b{name}\b", EPSILON_VALUE, body["expression"])
        fix_formula_sliders(body)
        plot = body.get("plot")
        variables = body.get("variables")
        if isinstance(plot, dict) and not plot.get("x") and isinstance(variables, list):
            # A plot with no x (Dec 11 eval, Adam): drawn against the first slider.
            first = next((v.get("symbol") for v in variables if isinstance(v, dict)), None)
            if isinstance(first, str):
                plot["x"] = first
    for key in ("edges", "loops"):
        for edge in body.get(key) or []:
            if isinstance(edge, dict):
                for wrong, right in EDGE_KEYS.items():
                    if wrong in edge and right not in edge:
                        edge[right] = edge.pop(wrong)
    return body


MIN_QUOTE_CHARS = 3  # contracts: a QuoteAnchor's quote has minLength 3
ANCHOR_KEYS = {"quote", "region", "box"}  # every anchor shape has one of these


def drop_short_quotes(elements: Any) -> None:
    """An element anchored on a quote too short to find reliably (a symbol like "W2" or "b1", a
    two-character Chinese label like "延迟") loses its anchor instead of failing the whole spec:
    the element still shows, without a link into the selection. GPT-4.1, Claude's backup, writes
    such quotes, and the repair call that would fix them takes ~20 s and often fails (Dec 11)."""
    for element in elements if isinstance(elements, list) else []:
        if not isinstance(element, dict):
            continue
        anchor = element.get("anchor")
        if not isinstance(anchor, dict):
            continue
        quote = anchor.get("quote")
        short = set(anchor) == {"quote"} and (
            not isinstance(quote, str) or len(quote.strip()) < MIN_QUOTE_CHARS
        )
        # An anchor of no known shape ({}, {"text": ...}): an element without a place, not a
        # failed drawing (Dec 11 eval: Adam's formula lost to `"anchor": {}`).
        shapeless = not (set(anchor) & ANCHOR_KEYS)
        if short or shapeless:
            element["anchor"] = None


def parse_spec(
    text: str, visual_type: VisualTypeName, language: Language
) -> tuple[Spec | None, list[str]]:
    """The final spec, with version, type and language forced to what was routed.

    Returns (spec, []) or (None, problems) where problems say what to repair.
    """
    try:
        data = extract_object(text)
    except (ValueError, json.JSONDecodeError) as error:
        return None, [f"invalid JSON: {error}"]
    data.pop("narration", None)  # written after the spec, in the same reply: not part of it
    data.update(version=1, type=visual_type, language=language)
    data.setdefault("glossary", [])
    if isinstance(data.get("body"), dict):
        data["body"] = tidy_body(visual_type, data["body"])
    drop_short_quotes(data.get("elements"))
    try:
        return Spec.model_validate(data), []
    except ValidationError as error:
        return None, [
            f"spec {'.'.join(map(str, issue['loc']))}: {issue['msg']}" for issue in error.errors()
        ]
