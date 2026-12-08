"""How a Source is shown to a model: trimmed, with region ids, table cell indices and numbered
code lines, so the model can write `cell` and `lines` anchors that point at real places."""

from __future__ import annotations

from typing import Any

from tujie_agent.contracts import Source, Spec


def source_view(source: Source, max_chars: int) -> dict[str, Any]:
    regions: list[dict[str, Any]] = []
    for region in source.regions:
        item: dict[str, Any] = {"id": region.id, "kind": region.kind}
        if region.kind == "figure":
            item["supported"] = False
        elif region.kind == "table" and region.cells:
            item["rows"] = [
                {"row": r, "cells": [cell.text for cell in row]}
                for r, row in enumerate(region.cells)
            ]
        elif region.kind == "code" and region.lines:
            item["language"] = region.language
            item["lines"] = [f"{n}: {line}" for n, line in enumerate(region.lines, start=1)]
        elif region.kind == "formula":
            item["text"] = region.latex or region.text
        regions.append(item)
    return {"text": source.text[:max_chars], "regions": regions}


def spec_view(spec: Spec) -> dict[str, Any]:
    return spec.model_dump(mode="json", exclude_none=True)
