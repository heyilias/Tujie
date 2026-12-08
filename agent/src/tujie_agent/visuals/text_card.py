from __future__ import annotations

from pydantic import BaseModel

from tujie_agent.contracts import RegionKind, Source, Spec, TextCardBody
from tujie_agent.visuals.base import parse_body, unknown_ids


class TextCardVisual:
    name: str = "text_card"
    body_model: type[BaseModel] = TextCardBody
    prompt_file: str = "visuals/text_card.v1.md"
    accepts: frozenset[RegionKind] = frozenset({"text", "formula", "table", "code", "figure"})

    def validate_body(self, spec: Spec, source: Source | None = None) -> list[str]:
        body, problems = parse_body(TextCardBody, spec)
        if not isinstance(body, TextCardBody):
            return problems
        return problems + unknown_ids(spec, body.points)
