"""Renders the dataset: eval/dataset/<id>.png + <id>.json for every item, and manifest.json."""

from __future__ import annotations

import hashlib
import io
import json
from pathlib import Path

from tujie_eval.dataset import DATASET_DIR, SCREEN_ORIGIN, Label, validate
from tujie_eval.items import ITEMS, ItemSpec
from tujie_eval.render import Rendered


def png_bytes(rendered: Rendered) -> bytes:
    buffer = io.BytesIO()
    rendered.image.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()


def label_for(spec: ItemSpec, rendered: Rendered) -> Label:
    width, height = rendered.image.size
    x, y = SCREEN_ORIGIN
    return Label(
        id=spec.id,
        image=f"{spec.id}.png",
        kind=spec.kind,  # type: ignore[arg-type]  # checked by validate()
        topic=spec.topic,
        expected_visual=spec.expected,
        acceptable_visuals=list(spec.also),
        language=spec.language,  # type: ignore[arg-type]
        key_terms=[list(group) for group in spec.terms],
        source_text=rendered.drawn,
        ocr_scored=spec.ocr_scored,
        screen_rect=[x, y, x + width, y + height],
        notes=spec.notes,
        render={"size": [width, height]},
    )


def build(out: Path = DATASET_DIR) -> dict[str, bytes]:
    """Every file of the dataset by name, rendered in memory."""
    files: dict[str, bytes] = {}
    manifest: list[dict[str, str]] = []
    for spec in ITEMS:
        rendered = spec.make()
        image = png_bytes(rendered)
        label = label_for(spec, rendered)
        problems = validate(label)
        if problems:
            raise ValueError(f"{spec.id}: " + "; ".join(problems))
        files[label.image] = image
        files[f"{spec.id}.json"] = label.to_json().encode("utf-8")
        manifest.append({"id": spec.id, "sha256": hashlib.sha256(image).hexdigest()})
    if len({m["id"] for m in manifest}) != len(manifest):
        raise ValueError("duplicate item ids")
    files["manifest.json"] = (
        json.dumps({"items": manifest}, indent=2, ensure_ascii=False) + "\n"
    ).encode("utf-8")
    return files


def write(files: dict[str, bytes], out: Path = DATASET_DIR) -> None:
    out.mkdir(parents=True, exist_ok=True)
    for stale in out.glob("*"):
        if stale.is_file() and stale.name not in files and stale.suffix in (".png", ".json"):
            stale.unlink()
    for name, data in files.items():
        (out / name).write_bytes(data)


def differences(files: dict[str, bytes], out: Path = DATASET_DIR) -> list[str]:
    """Names of the files that differ from (or are missing in) the folder."""
    changed = [
        name
        for name, data in files.items()
        if not (out / name).is_file() or (out / name).read_bytes() != data
    ]
    extra = [
        path.name
        for path in out.glob("*")
        if path.suffix in (".png", ".json") and path.name not in files
    ]
    return sorted(changed + extra)
