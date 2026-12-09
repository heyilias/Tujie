"""The runner against a real agent server (uvicorn, in a thread) on the offline fixture profile,
with scripted OCR: the HTTP + WebSocket protocol end to end, no keys, no network."""

from __future__ import annotations

import asyncio
import json
import socket
import threading
import time
from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path

import pytest
import uvicorn
from tujie_agent.adapters.ocr import FakeOcrEngine
from tujie_agent.api import create_app
from tujie_agent.config import AGENT_DIR, load_settings
from tujie_agent.container import Adapters, build_container
from tujie_agent.ports.ocr import OcrLine

from tujie_eval.client import run_all
from tujie_eval.dataset import DATASET_DIR, load_dataset
from tujie_eval.metrics import score_item

TOKEN = "eval-test-token"
FIXTURES = AGENT_DIR.parent / "contracts" / "fixtures"
PASSAGE = json.loads((FIXTURES / "sources" / "attention_paragraph.json").read_text("utf-8"))["text"]


def _free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return int(sock.getsockname()[1])


@pytest.fixture(scope="module")
def agent_url() -> Iterator[str]:
    settings = load_settings(AGENT_DIR / "config.yaml")
    settings = settings.model_copy(
        update={
            "pipeline": settings.pipeline.with_profile("fixture"),
            "storage": settings.storage.model_copy(update={"sqlite_path": None}),
        }
    )
    ocr = FakeOcrEngine([OcrLine(text=PASSAGE, box=(0, 0, 900, 30))])
    container = build_container(settings, adapters=Adapters(ocr=ocr))
    port = _free_port()
    server = uvicorn.Server(
        uvicorn.Config(create_app(container, TOKEN), host="127.0.0.1", port=port, log_level="error")
    )
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 10
    while not server.started and time.monotonic() < deadline:
        time.sleep(0.05)
    assert server.started
    yield f"http://127.0.0.1:{port}"
    server.should_exit = True
    thread.join(timeout=10)


def test_a_selection_streams_to_done_and_scores(agent_url: str) -> None:
    label = next(label for label in load_dataset() if label.id == "eq-attention")
    runs = asyncio.run(
        run_all(agent_url, TOKEN, [label], concurrency=2, timeout_s=20, language="en")
    )
    [run] = runs
    assert run["status"] == "done", run["error"]
    names = [a["event"]["event"] for a in run["events"] if a["event"]["event"] != "trace"]
    # The narrator streams one script event per element, so collapse the run of them.
    collapsed = [name for i, name in enumerate(names) if i == 0 or name != names[i - 1]]
    assert collapsed == ["routed", "spec_final", "script", "done"]
    assert names.count("script") >= 1
    times = [a["t_ms"] for a in run["events"]]
    assert times == sorted(times)
    score = score_item(label, run)
    # The scripted OCR read the fixture paragraph, so the fixture profile drew its flow spec.
    assert score.routed == "flow" and score.final_type == "flow"
    assert score.first_try is True and not score.fallback
    assert score.ocr_accuracy is not None and score.ocr_accuracy < 0.5  # not the drawn equation


def test_a_bad_token_is_a_recorded_failure(agent_url: str, tmp_path: Path) -> None:
    label = load_dataset()[0]
    (tmp_path / label.image).write_bytes((DATASET_DIR / label.image).read_bytes())
    [run] = asyncio.run(
        run_all(
            agent_url,
            "wrong",
            [replace(label)],
            concurrency=1,
            timeout_s=5,
            language=None,
            dataset_dir=tmp_path,
        )
    )
    assert run["status"] == "failed"
    assert "401" in run["error"]
