"""The labelled dataset: one PNG and one JSON label per item, under eval/dataset/."""

from __future__ import annotations

import json
from dataclasses import asdict, dataclass, field
from pathlib import Path
from typing import Any, Literal

EVAL_DIR = Path(__file__).resolve().parents[1]
DATASET_DIR = EVAL_DIR / "dataset"

VISUAL_TYPES = (
    "flow",
    "formula",
    "stepper",
    "concept_map",
    "timeline",
    "comparison",
    "table",
    "code_trace",
    "text_card",
    "figure",
)
"""The agent's visual types. `figure` is the tour drawn on the selection's own picture: labels and
callouts on a chart, or on a table screenshot (`features.table_tour`)."""
ContentKind = Literal["paragraph", "equation", "table", "code", "chart", "social"]
CONTENT_KINDS: tuple[str, ...] = ("paragraph", "equation", "table", "code", "chart", "social")
SCREEN_ORIGIN = (240, 180)
"""Where the crops are placed on the (pretend) screen: screen_rect = origin + crop size."""


@dataclass(frozen=True)
class Label:
    id: str
    image: str
    """PNG file name, relative to the dataset folder."""
    kind: ContentKind
    topic: str
    """What the passage does: process, mechanism, comparison, history, definition, ..."""
    expected_visual: str
    acceptable_visuals: list[str]
    """Other visual types a good TA could defend; `expected_visual` is always acceptable too."""
    language: Literal["en", "zh"]
    key_terms: list[list[str]]
    """Concepts a good explanation mentions. Each is a list of synonyms (any one counts)."""
    source_text: str
    """Exactly the text drawn on the image, in reading order: the OCR reference."""
    ocr_scored: bool
    """False where reading order is undefined (scattered chart labels): no OCR accuracy then."""
    screen_rect: list[int]
    notes: str = ""
    render: dict[str, Any] = field(default_factory=dict)

    @property
    def acceptable(self) -> set[str]:
        return {self.expected_visual, *self.acceptable_visuals}

    def to_json(self) -> str:
        return json.dumps(asdict(self), ensure_ascii=False, indent=2) + "\n"


def validate(label: Label) -> list[str]:
    """Problems with a label; empty when it is sound."""
    problems: list[str] = []
    if label.kind not in CONTENT_KINDS:
        problems.append(f"unknown kind {label.kind!r}")
    for visual in label.acceptable:
        if visual not in VISUAL_TYPES:
            problems.append(f"unknown visual type {visual!r}")
    if label.expected_visual in label.acceptable_visuals:
        problems.append("expected_visual is repeated in acceptable_visuals")
    if label.language not in ("en", "zh"):
        problems.append(f"unknown language {label.language!r}")
    if not label.key_terms or any(
        not group or not all(t.strip() for t in group) for group in label.key_terms
    ):
        problems.append("key_terms must be non-empty groups of non-empty terms")
    if not label.source_text.strip():
        problems.append("empty source_text")
    x1, y1, x2, y2 = label.screen_rect
    if not (x2 > x1 >= 0 and y2 > y1 >= 0):
        problems.append(f"bad screen_rect {label.screen_rect}")
    return problems


def load_label(path: Path) -> Label:
    data = json.loads(path.read_text(encoding="utf-8"))
    return Label(**data)


def load_dataset(directory: Path = DATASET_DIR) -> list[Label]:
    """Every label in the folder, sorted by id. Raises ValueError on a broken label."""
    labels = [
        load_label(path)
        for path in sorted(directory.glob("*.json"))
        if path.name != "manifest.json"
    ]
    for label in labels:
        problems = validate(label)
        if not (directory / label.image).is_file():
            problems.append(f"missing image {label.image}")
        if problems:
            raise ValueError(f"{label.id}: " + "; ".join(problems))
    ids = [label.id for label in labels]
    if len(set(ids)) != len(ids):
        raise ValueError("duplicate item ids")
    return sorted(labels, key=lambda label: label.id)
