"""Builds the report of a run (JSON + Markdown) and the comparison of two runs."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any

from tujie_eval import judge as judging
from tujie_eval.dataset import Label
from tujie_eval.metrics import MILESTONES, by_kind, confusion, score_item, summarize

Report = dict[str, Any]

HEADLINE: list[tuple[str, str]] = [
    ("completed", "Completed (done event)"),
    ("routing_exact", "Routing accuracy, exact"),
    ("routing_acceptable", "Routing accuracy, acceptable"),
    ("final_type_acceptable", "Drawn visual type acceptable"),
    ("first_try_grounding", "First-try grounding pass"),
    ("anchors_first_try", "Anchors grounded on first try"),
    ("repaired", "Repaired by the model"),
    ("fallback", "Text-card fallback"),
    ("kind_detected", "Tables / code read as such by ingest (table: table or figure)"),
    ("errors", "Errors"),
    ("timeouts", "Timeouts"),
]
LOWER_IS_BETTER = {"repaired", "fallback", "errors", "timeouts"}


def build_report(
    labels: Sequence[Label], runs: Sequence[Mapping[str, Any]], meta: Mapping[str, Any]
) -> Report:
    by_id = {label.id: label for label in labels}
    scores = [score_item(by_id[str(run["id"])], run) for run in runs if run["id"] in by_id]
    return {
        "meta": dict(meta),
        "summary": summarize(scores),
        "by_kind": by_kind(scores),
        "confusion": confusion(scores),
        "items": [s.to_dict() for s in scores],
        "runs": list(runs),
    }


# ---------------------------------------------------------------- formatting


def fmt_rate(value: Mapping[str, Any] | None) -> str:
    if not value or value.get("value") is None:
        return "–"
    return f"{value['value']:.0%} ({value['num']}/{value['den']})"


def fmt_pct(value: float | None, digits: int = 0) -> str:
    return "–" if value is None else f"{value:.{digits}%}"


def fmt_ms(value: float | None) -> str:
    return "–" if value is None else f"{value:,.0f}"


def fmt_cny(value: float | None) -> str:
    return "–" if value is None else f"¥{value:.4f}"


def _cell(text: str) -> str:
    return text.replace("|", "\\|").replace("\n", " ")


def _table(header: Sequence[str], rows: Sequence[Sequence[str]]) -> list[str]:
    lines = ["| " + " | ".join(header) + " |", "|" + "---|" * len(header)]
    lines += ["| " + " | ".join(_cell(c) for c in row) + " |" for row in rows]
    return lines


def to_markdown(report: Report) -> str:
    meta, summary = report["meta"], report["summary"]
    out = [f"# TuJie eval: {meta.get('label', 'run')} ({meta.get('started', '')})", ""]
    agent = meta.get("agent") or {}
    out.append(
        f"Agent {meta.get('url')} (version {agent.get('version', '?')}, protocol "
        f"{agent.get('protocol_version', '?')}); {summary['items']} items of the dataset "
        f"({meta.get('dataset_items')} in all); concurrency {meta.get('concurrency')}; "
        f"timeout {meta.get('timeout_s')} s; language override {meta.get('language') or 'none'}; "
        f"took {meta.get('duration_s', 0):.0f} s."
    )
    if meta.get("note"):
        out += ["", f"Note: {meta['note']}"]
    out += ["", "## Headline", ""]
    rows = [[name, fmt_rate(summary[key])] for key, name in HEADLINE]
    coverage, drawn = summary["key_term_coverage"], summary["key_term_coverage_drawn"]
    rows += [
        [
            "Key-term coverage (fallback counts 0)",
            f"{fmt_pct(coverage['value'])} (n={coverage['n']})",
        ],
        ["Key-term coverage, drawn answers only", f"{fmt_pct(drawn['value'])} (n={drawn['n']})"],
        [
            "OCR character accuracy (mean / micro)",
            f"{fmt_pct(summary['ocr_accuracy']['value'], 1)} / "
            f"{fmt_pct(summary['ocr_accuracy_micro'], 1)} (n={summary['ocr_accuracy']['n']})",
        ],
        [
            "Cost per selection (mean / median / max)",
            f"{fmt_cny(summary['cost_cny']['mean'])} / {fmt_cny(summary['cost_cny']['median'])} / "
            f"{fmt_cny(summary['cost_cny']['max'])}",
        ],
        ["Cache hits", str(summary["cache_hits"])],
    ]
    out += _table(["Metric", "Value"], rows)

    out += ["", "## Latency (ms after the request)", ""]
    out += _table(
        ["Milestone", "n", "p50", "p95", "Timed by"],
        [
            [m, str(v["n"]), fmt_ms(v["p50"]), fmt_ms(v["p95"]), v["source"] or "–"]
            for m, v in ((m, summary["latency_ms"][m]) for m in MILESTONES)
        ],
    )

    out += ["", "## By content kind", ""]
    kind_rows = []
    for kind, s in report["by_kind"].items():
        kind_rows.append(
            [
                kind,
                str(s["items"]),
                fmt_rate(s["routing_acceptable"]),
                fmt_rate(s["fallback"]),
                fmt_rate(s["first_try_grounding"]),
                fmt_pct(s["key_term_coverage"]["value"]),
                fmt_pct(s["ocr_accuracy"]["value"], 1),
                fmt_ms(s["latency_ms"]["spec_final"]["p50"]),
            ]
        )
    out += _table(
        [
            "Kind",
            "n",
            "Routing ok",
            "Fallback",
            "First-try grounded",
            "Coverage",
            "OCR",
            "spec_final p50",
        ],
        kind_rows,
    )

    out += ["", "## Routing (expected → routed)", ""]
    confusion_rows = [
        [expected, ", ".join(f"{t} ×{n}" for t, n in sorted(routed.items(), key=lambda x: -x[1]))]
        for expected, routed in sorted(report["confusion"].items())
    ]
    out += (
        _table(["Expected", "Routed"], confusion_rows) if confusion_rows else ["(no routed events)"]
    )

    failing = [i for i in report["items"] if i["problems"]]
    out += ["", f"## Items with problems ({len(failing)} of {len(report['items'])})", ""]
    if failing:
        out += _table(
            ["Item", "Kind", "Expected", "Routed", "Drawn", "Problems"],
            [
                [
                    i["id"],
                    i["kind"],
                    i["expected"],
                    i["routed"] or "–",
                    i["final_type"] or "–",
                    "; ".join(p[:140] for p in i["problems"]),
                ]
                for i in failing
            ],
        )
    else:
        out.append("None.")
    if report.get("judge"):
        out += judging.to_markdown(report["judge"])
    return "\n".join(out) + "\n"


# ---------------------------------------------------------------- comparison


def _value(entry: Any) -> float | None:
    if isinstance(entry, Mapping):
        value = entry.get("value")
        return float(value) if value is not None else None
    return float(entry) if isinstance(entry, int | float) else None


def _delta(a: float | None, b: float | None, as_pct: bool) -> str:
    if a is None or b is None:
        return "–"
    diff = b - a
    if as_pct:
        return f"{diff * 100:+.1f} pt"
    return f"{diff:+,.0f}"


def compare(a: Report, b: Report) -> str:
    """Markdown: headline metrics of run A and run B with B − A, then the items that changed."""
    sa, sb = a["summary"], b["summary"]
    la, lb = a["meta"].get("label", "A"), b["meta"].get("label", "B")
    out = [f"# Compare: {la} → {lb}", ""]
    out.append(f"A = {la} ({a['meta'].get('started')}), B = {lb} ({b['meta'].get('started')}).")
    out += [""]
    rows = []
    for key, name in [
        *HEADLINE,
        ("key_term_coverage", "Key-term coverage"),
        ("key_term_coverage_drawn", "Key-term coverage, drawn only"),
        ("ocr_accuracy", "OCR character accuracy"),
    ]:
        va, vb = _value(sa.get(key)), _value(sb.get(key))
        better = ""
        if va is not None and vb is not None and va != vb:
            improved = (vb < va) if key in LOWER_IS_BETTER else (vb > va)
            better = " (better)" if improved else " (worse)"
        rows.append([name, fmt_pct(va, 1), fmt_pct(vb, 1), _delta(va, vb, True) + better])
    for milestone in MILESTONES:
        for q in ("p50", "p95"):
            va, vb = sa["latency_ms"][milestone][q], sb["latency_ms"][milestone][q]
            rows.append([f"{milestone} {q} (ms)", fmt_ms(va), fmt_ms(vb), _delta(va, vb, False)])
    ca, cb = sa["cost_cny"]["mean"], sb["cost_cny"]["mean"]
    rows.append(
        [
            "Cost per selection (mean)",
            fmt_cny(ca),
            fmt_cny(cb),
            "–" if ca is None or cb is None else f"{cb - ca:+.4f}",
        ]
    )
    ja, jb = a.get("judge"), b.get("judge")
    if ja and jb:
        for criterion in (*judging.CRITERIA, "overall"):
            va = ja["overall"] if criterion == "overall" else ja["means"].get(criterion)
            vb = jb["overall"] if criterion == "overall" else jb["means"].get(criterion)
            name = judging.CRITERION_NAMES.get(criterion, "Overall")
            cells = ["–" if v is None else f"{v:.2f}" for v in (va, vb)]
            diff = "–" if va is None or vb is None else f"{vb - va:+.2f}"
            rows.append([f"Judge: {name}", *cells, diff])
    out += _table(["Metric", "A", "B", "B − A"], rows)

    items_a = {i["id"]: i for i in a["items"]}
    changed = []
    for item in b["items"]:
        before = items_a.get(item["id"])
        if before is None:
            continue
        diffs = []
        for key in ("status", "routed", "final_type", "fallback", "first_try"):
            if before.get(key) != item.get(key):
                diffs.append(f"{key} {before.get(key)} → {item.get(key)}")
        ca_, cb_ = before.get("coverage"), item.get("coverage")
        if ca_ is not None and cb_ is not None and abs(cb_ - ca_) >= 0.2:
            diffs.append(f"coverage {ca_:.0%} → {cb_:.0%}")
        if diffs:
            changed.append([item["id"], item["kind"], "; ".join(diffs)])
    only = sorted(set(items_a) ^ {i["id"] for i in b["items"]})
    out += ["", f"## Items that changed ({len(changed)})", ""]
    out += _table(["Item", "Kind", "A → B"], changed) if changed else ["None."]
    if only:
        out += ["", f"Items in only one run (not compared): {', '.join(only)}"]
    return "\n".join(out) + "\n"
