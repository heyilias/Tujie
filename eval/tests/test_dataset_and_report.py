from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

import pytest

from tujie_eval.agent_config import eval_config
from tujie_eval.client import explain_body, read_token
from tujie_eval.dataset import CONTENT_KINDS, DATASET_DIR, load_dataset
from tujie_eval.report import build_report, compare, to_markdown


def test_the_dataset_is_complete_and_consistent() -> None:
    labels = load_dataset()
    assert len(labels) >= 40
    assert {label.kind for label in labels} == set(CONTENT_KINDS)
    assert {label.language for label in labels} == {"en", "zh"}
    manifest = json.loads((DATASET_DIR / "manifest.json").read_text(encoding="utf-8"))
    hashes = {entry["id"]: entry["sha256"] for entry in manifest["items"]}
    assert set(hashes) == {label.id for label in labels}
    for label in labels:
        image = (DATASET_DIR / label.image).read_bytes()
        assert hashlib.sha256(image).hexdigest() == hashes[label.id], label.id
        width = int.from_bytes(image[16:20], "big")
        height = int.from_bytes(image[20:24], "big")
        x1, y1, x2, y2 = label.screen_rect
        assert (x2 - x1, y2 - y1) == (width, height), label.id
        assert len(label.source_text) < 1500, label.id  # the agent reads at most 1500 chars


def test_the_request_body_is_the_apps() -> None:
    label = load_dataset()[0]
    body = explain_body(label, b"\x89PNG", "en")
    assert set(body) == {"screen_rect", "crop_png_base64", "document_hint", "language_override"}
    assert body["screen_rect"] == label.screen_rect
    assert body["crop_png_base64"] == "iVBORw=="


def test_the_token_comes_from_the_env_or_the_env_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    env = tmp_path / ".env"
    env.write_text("OTHER=1\nTUJIE_TOKEN='abc'\n", encoding="utf-8")
    monkeypatch.delenv("TUJIE_TOKEN", raising=False)
    assert read_token(env) == "abc"
    assert read_token(tmp_path / "missing") is None
    monkeypatch.setenv("TUJIE_TOKEN", "from-env")
    assert read_token(env) == "from-env"


def test_the_eval_agent_config_changes_only_port_and_storage() -> None:
    base: dict[str, Any] = {
        "server": {"host": "127.0.0.1", "port": 8765},
        "storage": {"sqlite_path": "~/x"},
        "a": 1,
    }
    config = eval_config(base, 8799)
    assert config == {
        "server": {"host": "127.0.0.1", "port": 8799},
        "storage": {"sqlite_path": None},
        "a": 1,
    }
    assert base["server"]["port"] == 8765  # the input is not changed


def _run(item_id: str, routed: str, fallback: bool) -> dict[str, object]:
    note = "publish failed (ungrounded): x; showing a text card" if fallback else None
    return {
        "id": item_id,
        "status": "done",
        "events": [
            {"t_ms": 50.0, "event": {"event": "routed", "visual_type": routed}},
            {"t_ms": 60.0, "event": {"event": "trace", "step": "publish", "note": note}},
            {"t_ms": 90.0, "event": {"event": "done", "total_ms": 80, "total_cost_cny": 0.0}},
        ],
    }


def test_report_and_compare() -> None:
    labels = load_dataset()[:2]
    first, second = labels
    runs_a = [
        _run(first.id, first.expected_visual, True),
        _run(second.id, "text_card", False),
    ]
    runs_b = [
        _run(first.id, first.expected_visual, False),
        _run(second.id, second.expected_visual, False),
    ]
    a = build_report(labels, runs_a, {"label": "v1", "url": "u", "duration_s": 1})
    b = build_report(labels, runs_b, {"label": "v2", "url": "u", "duration_s": 1})
    assert a["summary"]["fallback"]["num"] == 1
    markdown = to_markdown(a)
    assert "## Headline" in markdown and first.id in markdown
    diff = compare(a, b)
    assert "Text-card fallback | 50.0% | 0.0% | -50.0 pt (better)" in diff
    assert "fallback True → False" in diff
