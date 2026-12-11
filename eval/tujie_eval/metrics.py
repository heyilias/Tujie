"""Scores one recorded run of one item, and summarises a whole run. Pure functions, no I/O.

What a run is: the events the agent streamed for one selection, each with the time it arrived
(ms after the POST was sent). Everything here is derived from those events, so a recorded run
can be re-scored when a metric changes (`run.py --rescore`).
"""

from __future__ import annotations

import re
import statistics
import unicodedata
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import asdict, dataclass, field
from typing import Any

from rapidfuzz.distance import Levenshtein

from tujie_eval.dataset import Label

Event = dict[str, Any]

MILESTONES = ("routed", "first_partial", "spec_final", "first_audio", "done")
"""Latency milestones, in the order a user sees them."""
SERVER_TIMING_KEYS = {
    "routed": "routed_ms",
    "first_partial": "first_partial_ms",
    "spec_final": "spec_final_ms",
    "first_audio": "first_audio_ms",
    "done": "done_ms",
}
"""Field names in the optional `done.timings` object (speed's contract addition)."""

PRE_CHECK_STEPS = {"ingest", "read_formula", "route", "cache", "fill", "fixture_spec"}
"""A fallback from one of these replaced the model's spec before `check` saw it."""
FALLBACK_TITLES = {"Key points", "要点"}
FALLBACK_SUMMARIES = {
    "A drawing could not be made, so here are the key points of the selection.",
    "无法生成图解，这里列出所选内容的要点。",
}
_ANCHORS_NOT_FOUND = re.compile(r"(\d+) of (\d+) anchors not found")
_ELEMENT_ID = re.compile(r"^e\d+$")
_PUNCT = str.maketrans({"“": '"', "”": '"', "‘": "'", "’": "'", "–": "-", "—": "-", "−": "-"})

LOW_COVERAGE = 0.5
LOW_OCR = 0.9
REGION_KIND: dict[str, tuple[str, ...]] = {"table": ("table", "figure"), "code": ("code",)}
"""Content kinds whose region kind ingest should detect, and the region kinds that count (tables
and code have their own readers and visual types; the others are read as text, or formula with a
layout model). A table screenshot read as a `figure` region is the intended route, not a miss:
with `features.table_tour` (on in agent/config.yaml) ingest makes it a figure on purpose, so the
filler tours the table picture and reads the cells from it (see `_table_picture` in
agent/src/tujie_agent/pipeline/steps/ingest.py). Read as text, a table is still a miss."""


# ---------------------------------------------------------------- text helpers


def normalize(text: str) -> str:
    """NFKC, unified quotes and dashes, lower case, collapsed spaces."""
    text = unicodedata.normalize("NFKC", text).translate(_PUNCT).lower()
    return re.sub(r"\s+", " ", text).strip()


def char_accuracy(hypothesis: str, reference: str) -> float:
    """1 - character error rate, ignoring whitespace (OCR line breaks and spacing differ from
    the layout, not the content), clamped to [0, 1]."""
    ref = re.sub(r"\s+", "", unicodedata.normalize("NFKC", reference).translate(_PUNCT))
    hyp = re.sub(r"\s+", "", unicodedata.normalize("NFKC", hypothesis).translate(_PUNCT))
    if not ref:
        return 1.0 if not hyp else 0.0
    return max(0.0, 1.0 - Levenshtein.distance(hyp, ref) / len(ref))


def char_errors(hypothesis: str, reference: str) -> tuple[int, int]:
    """(edit distance, reference length) without whitespace: for a micro-averaged CER."""
    ref = re.sub(r"\s+", "", unicodedata.normalize("NFKC", reference).translate(_PUNCT))
    hyp = re.sub(r"\s+", "", unicodedata.normalize("NFKC", hypothesis).translate(_PUNCT))
    return min(Levenshtein.distance(hyp, ref), len(ref)), len(ref)


def term_found(term: str, text: str) -> bool:
    """`term` occurs in `text` (both normalised), starting at a word boundary when it starts
    with a letter or digit. No boundary at the end, so a stem ("normaliz") matches
    "normalization" and "gradient" matches "gradients". Chinese terms match anywhere."""
    needle = normalize(term).replace("-", " ")
    haystack = normalize(text).replace("-", " ")
    if not needle:
        return False
    prefix = r"(?<![0-9a-z])" if needle[0].isascii() and needle[0].isalnum() else ""
    return re.search(prefix + re.escape(needle), haystack) is not None


def coverage(groups: Sequence[Sequence[str]], text: str) -> tuple[float, list[str]]:
    """Share of key-term groups with at least one synonym in `text`, and the missing groups
    (by their first term)."""
    if not groups:
        return 1.0, []
    missing = [group[0] for group in groups if not any(term_found(t, text) for t in group)]
    return 1 - len(missing) / len(groups), missing


def _strings(value: Any) -> Iterable[str]:
    if isinstance(value, str):
        if not _ELEMENT_ID.match(value):
            yield value
    elif isinstance(value, list):
        for item in value:
            yield from _strings(item)
    elif isinstance(value, dict):
        for item in value.values():
            yield from _strings(item)


def explanation_text(
    spec: Mapping[str, Any],
    script: Sequence[Mapping[str, Any]] = (),
    lesson: Mapping[str, Any] | None = None,
) -> str:
    """What the explanation says in its own words: title, summary, element labels and English
    terms, glossary, body strings, the lesson (hook, analogy) and the narration (say + note).
    Anchors and the words read aloud from the source are left out: quoting the source is not
    explaining it."""
    parts: list[str] = [str(spec.get("title", "")), str(spec.get("summary", ""))]
    if lesson:
        parts += [str(lesson.get("hook", "")), str(lesson.get("analogy") or "")]
    for element in spec.get("elements", []) or []:
        parts += [str(element.get("label", "")), str(element.get("term_en") or "")]
    for entry in spec.get("glossary", []) or []:
        parts += [str(entry.get("en", "")), str(entry.get("zh", ""))]
    parts += list(_strings(spec.get("body", {})))
    for segment in script:
        parts += [str(segment.get("say", "")), str(segment.get("note", ""))]
    return "\n".join(p for p in parts if p)


def percentile(values: Sequence[float], q: float) -> float | None:
    """Linear-interpolated percentile (q in [0, 100]), like numpy's default; None if empty."""
    if not values:
        return None
    ordered = sorted(values)
    position = (len(ordered) - 1) * q / 100
    low = int(position)
    high = min(low + 1, len(ordered) - 1)
    return ordered[low] + (ordered[high] - ordered[low]) * (position - low)


# ---------------------------------------------------------------- one item


@dataclass
class ItemScore:
    id: str
    kind: str
    language: str
    expected: str
    status: str
    """done, error, timeout or failed (could not talk to the agent)."""
    routed: str | None = None
    final_type: str | None = None
    route_exact: bool | None = None
    route_acceptable: bool | None = None
    final_acceptable: bool | None = None
    fallback: bool = False
    fallback_step: str | None = None
    fallback_code: str | None = None
    error_code: str | None = None
    cache_hit: bool = False
    first_try: bool | None = None
    """The model's first spec passed the checker with no repair, trim or fallback; None when
    no model spec was checked (error, cache hit, fallback before check)."""
    anchors_total: int | None = None
    anchors_failed_first: int | None = None
    repaired: bool = False
    trimmed: bool = False
    grounded_final: tuple[int, int] | None = None
    coverage: float | None = None
    """Key-term coverage; 0 for a fallback card (it only quotes the source), None on error."""
    coverage_raw: float | None = None
    terms_missing: list[str] = field(default_factory=list)
    ocr_accuracy: float | None = None
    ocr_errors: tuple[int, int] | None = None
    region_kinds: list[str] = field(default_factory=list)
    kind_detected: bool | None = None
    """For tables and code: did ingest read a region of that kind? None for other kinds."""
    latency_client: dict[str, float | None] = field(default_factory=dict)
    latency_server: dict[str, float | None] = field(default_factory=dict)
    cost_cny: float | None = None
    problems: list[str] = field(default_factory=list)

    def latency(self, milestone: str) -> tuple[float | None, str | None]:
        """The server's timing when the agent sent one, else the arrival time at the client."""
        server = self.latency_server.get(milestone)
        if server is not None:
            return server, "server"
        client = self.latency_client.get(milestone)
        return (client, "client") if client is not None else (None, None)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def _first(events: Sequence[Mapping[str, Any]], name: str) -> Mapping[str, Any] | None:
    return next((e for e in events if e.get("event") == name), None)


def parse_check_note(note: str | None) -> tuple[int, int] | None:
    """(failed, total) from the check step's note "N of M anchors not found"."""
    match = _ANCHORS_NOT_FOUND.search(note or "")
    return (int(match.group(1)), int(match.group(2))) if match else None


def find_fallback(
    traces: Sequence[Mapping[str, Any]], card_shown: bool = False
) -> tuple[str, str] | None:
    """(step, error code) of the trace note that announced a text-card fallback.

    The orchestrator notes it as "<step> failed (<code>): ...; showing a text card" on the
    failed step's trace. Notes are cut at 300 characters, so when a fallback card was shown
    (`card_shown`) a "<step> failed (<code>)" note without the ending counts too, unless it is
    the after-publish kind ("...; the answer stays as shown")."""
    for trace in traces:
        note = str(trace.get("note") or "")
        step = str(trace.get("step"))
        match = re.search(rf"\b{re.escape(step)} failed \(([^)]*)\)", note)
        if "showing a text card" in note:
            return (step, match.group(1)) if match else (step, "")
        if card_shown and match and "the answer stays as shown" not in note[match.end() :]:
            return step, match.group(1)
    return None


def is_fallback_card(spec: Mapping[str, Any] | None) -> bool:
    return bool(
        spec
        and spec.get("type") == "text_card"
        and spec.get("title") in FALLBACK_TITLES
        and spec.get("summary") in FALLBACK_SUMMARIES
    )


def score_item(label: Label, run: Mapping[str, Any]) -> ItemScore:
    """Scores one item's recorded run: `{"status", "error", "events": [{"t_ms", "event"}]}`."""
    arrivals: list[Mapping[str, Any]] = list(run.get("events", []))
    events = [a["event"] for a in arrivals]
    score = ItemScore(
        id=label.id,
        kind=label.kind,
        language=label.language,
        expected=label.expected_visual,
        status=str(run.get("status", "failed")),
    )
    if score.status in ("timeout", "failed"):
        score.problems.append(f"{score.status}: {run.get('error') or ''}".strip(": "))

    # Latency at the client: first arrival of each milestone.
    firsts = {
        "routed": "routed",
        "first_partial": "spec_partial",
        "spec_final": "spec_final",
        "first_audio": "audio",
        "done": "done",
    }
    for milestone, name in firsts.items():
        arrival = next((a for a in arrivals if a["event"].get("event") == name), None)
        score.latency_client[milestone] = float(arrival["t_ms"]) if arrival else None

    traces = [e for e in events if e.get("event") == "trace"]
    routed = _first(events, "routed")
    final = _first(events, "spec_final")
    done = _first(events, "done")
    error = _first(events, "error")
    # Each script event replaces the previous one: the last has every say written.
    script_event = next((e for e in reversed(events) if e.get("event") == "script"), None)
    spec = final.get("spec") if final else None

    if done is not None:
        timings = done.get("timings") or {}
        for milestone, key in SERVER_TIMING_KEYS.items():
            value = timings.get(key)
            score.latency_server[milestone] = float(value) if value is not None else None
        if score.latency_server.get("done") is None and done.get("total_ms") is not None:
            score.latency_server["done"] = float(done["total_ms"])
        score.cost_cny = float(done.get("total_cost_cny") or 0.0)
    if error is not None:
        score.status = "error"
        score.error_code = str(error.get("code"))
        score.problems.append(f"error {score.error_code}: {error.get('message', '')}")

    # Routing: the router's choice (routed), and what was finally drawn (spec_final).
    if routed is not None:
        score.routed = str(routed.get("visual_type"))
        score.route_exact = score.routed == label.expected_visual
        score.route_acceptable = score.routed in label.acceptable
        if not score.route_acceptable:
            score.problems.append(f"routed {score.routed}, expected {label.expected_visual}")
    if spec is not None:
        score.final_type = str(spec.get("type"))
        score.final_acceptable = score.final_type in label.acceptable

    # Fallback, cache, repair.
    card = is_fallback_card(spec)
    found = find_fallback(traces, card_shown=card)
    if found is not None or card:
        score.fallback = True
        score.fallback_step, score.fallback_code = found or (None, None)
        where = f" at {score.fallback_step} ({score.fallback_code})" if found else ""
        score.problems.append(f"text-card fallback{where}")
    notes = {str(t.get("step")): str(t.get("note") or "") for t in traces}
    score.cache_hit = "cache hit" in notes.get("cache", "")
    repair_note = notes.get("repair", "")
    score.repaired = "repaired" in repair_note
    score.trimmed = "dropped" in repair_note
    repair_trace = next((t for t in traces if t.get("step") == "repair"), None)
    repair_acted = bool(repair_note) or bool(repair_trace and repair_trace.get("model"))

    # First-try grounding (the deterministic checker on the model's first spec).
    check_trace = next((t for t in traces if t.get("step") == "check"), None)
    fallback_before_check = score.fallback and score.fallback_step in PRE_CHECK_STEPS
    if check_trace is not None and not score.cache_hit and not fallback_before_check:
        counts = parse_check_note(check_trace.get("note"))
        failed = counts[0] if counts else 0
        score.first_try = failed == 0 and not repair_acted and not score.fallback
        if counts:
            score.anchors_failed_first, score.anchors_total = counts
        elif score.first_try and final is not None:
            score.anchors_failed_first = 0
            score.anchors_total = len(final.get("grounding", []) or [])
        if not score.first_try:
            detail = f"{failed} of {counts[1]} anchors not found" if counts else "body problems"
            action = "repaired" if score.repaired else "trimmed" if score.trimmed else "not fixed"
            score.problems.append(f"first try failed ({detail}; {action})")
    if final is not None:
        grounding = final.get("grounding", []) or []
        score.grounded_final = (sum(1 for g in grounding if g.get("ok")), len(grounding))

    # Key-term coverage.
    if spec is not None:
        segments = (script_event or {}).get("segments", []) or []
        lesson = (script_event or {}).get("lesson")
        raw, missing = coverage(label.key_terms, explanation_text(spec, segments, lesson))
        score.coverage_raw = raw
        score.coverage = 0.0 if score.fallback else raw
        score.terms_missing = missing
        if score.coverage < LOW_COVERAGE and not score.fallback:
            score.problems.append(f"coverage {raw:.0%} (missing: {', '.join(missing)})")

    # OCR accuracy, when the Source was read from the crop; region kinds found by ingest.
    source = (final or {}).get("source") or {}
    score.region_kinds = [str(r.get("kind")) for r in source.get("regions", []) or []]
    wanted = REGION_KIND.get(label.kind)
    if wanted is not None and source:
        score.kind_detected = any(kind in wanted for kind in score.region_kinds)
        if not score.kind_detected:
            read_as = ", ".join(score.region_kinds) or "none"
            score.problems.append(f"read as {read_as}, not {' or '.join(wanted)}")
    if label.ocr_scored and source.get("origin") == "ocr":
        text = str(source.get("text", ""))
        score.ocr_accuracy = char_accuracy(text, label.source_text)
        score.ocr_errors = char_errors(text, label.source_text)
        if score.ocr_accuracy < LOW_OCR:
            score.problems.append(f"OCR accuracy {score.ocr_accuracy:.0%}")
    return score


# ---------------------------------------------------------------- the whole run


@dataclass(frozen=True)
class Rate:
    num: int
    den: int

    @property
    def value(self) -> float | None:
        return self.num / self.den if self.den else None

    def to_dict(self) -> dict[str, Any]:
        return {"value": self.value, "num": self.num, "den": self.den}


def rate(flags: Iterable[bool | None]) -> Rate:
    """Share of True among the flags that are not None."""
    known = [f for f in flags if f is not None]
    return Rate(sum(1 for f in known if f), len(known))


def _mean(values: Iterable[float | None]) -> dict[str, Any]:
    known = [v for v in values if v is not None]
    return {"value": statistics.fmean(known) if known else None, "n": len(known)}


def summarize(scores: Sequence[ItemScore]) -> dict[str, Any]:
    """Headline metrics of a run (see eval/README.md for what each one means)."""
    finished = [s for s in scores if s.status in ("done", "error")]
    answered = [s for s in scores if s.final_type is not None]
    anchors_total = sum(s.anchors_total or 0 for s in scores if s.anchors_total is not None)
    anchors_ok = sum(
        (s.anchors_total or 0) - (s.anchors_failed_first or 0)
        for s in scores
        if s.anchors_total is not None
    )
    edits = [s.ocr_errors for s in scores if s.ocr_errors is not None]
    ref_chars = sum(e[1] for e in edits)
    latency: dict[str, Any] = {}
    for milestone in MILESTONES:
        values: list[float] = []
        sources: set[str] = set()
        for s in scores:
            value, source = s.latency(milestone)
            if value is not None and source is not None:
                values.append(value)
                sources.add(source)
        latency[milestone] = {
            "n": len(values),
            "p50": percentile(values, 50),
            "p95": percentile(values, 95),
            "source": "/".join(sorted(sources)) or None,
        }
    costs = [s.cost_cny for s in scores if s.cost_cny is not None]
    return {
        "items": len(scores),
        "completed": rate(s.status == "done" for s in scores).to_dict(),
        "errors": rate(s.status == "error" for s in scores).to_dict(),
        "timeouts": rate(s.status == "timeout" for s in scores).to_dict(),
        "routing_exact": rate(s.route_exact for s in scores).to_dict(),
        "routing_acceptable": rate(s.route_acceptable for s in scores).to_dict(),
        "final_type_acceptable": rate(s.final_acceptable for s in scores).to_dict(),
        "first_try_grounding": rate(s.first_try for s in scores).to_dict(),
        "anchors_first_try": Rate(anchors_ok, anchors_total).to_dict(),
        "repaired": rate(s.repaired for s in finished).to_dict(),
        "fallback": rate(s.fallback for s in finished).to_dict(),
        "cache_hits": sum(1 for s in scores if s.cache_hit),
        "key_term_coverage": _mean(s.coverage for s in answered),
        "key_term_coverage_drawn": _mean(s.coverage for s in answered if not s.fallback),
        "kind_detected": rate(s.kind_detected for s in scores).to_dict(),
        "ocr_accuracy": _mean(s.ocr_accuracy for s in scores),
        "ocr_accuracy_micro": (1 - sum(e[0] for e in edits) / ref_chars) if ref_chars else None,
        "latency_ms": latency,
        "cost_cny": {
            "n": len(costs),
            "mean": statistics.fmean(costs) if costs else None,
            "median": statistics.median(costs) if costs else None,
            "max": max(costs) if costs else None,
            "total": sum(costs) if costs else None,
        },
    }


def by_kind(scores: Sequence[ItemScore]) -> dict[str, dict[str, Any]]:
    kinds = sorted({s.kind for s in scores})
    return {kind: summarize([s for s in scores if s.kind == kind]) for kind in kinds}


def confusion(scores: Sequence[ItemScore]) -> dict[str, dict[str, int]]:
    """expected visual type -> routed type -> count."""
    table: dict[str, dict[str, int]] = {}
    for s in scores:
        if s.routed is None:
            continue
        row = table.setdefault(s.expected, {})
        row[s.routed] = row.get(s.routed, 0) + 1
    return table
