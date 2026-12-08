from __future__ import annotations

from pydantic import BaseModel

from tujie_agent.contracts import FlowBody, RegionKind, Source, Spec
from tujie_agent.visuals.base import parse_body, unknown_ids


class FlowVisual:
    name: str = "flow"
    body_model: type[BaseModel] = FlowBody
    prompt_file: str = "visuals/flow.v1.md"
    accepts: frozenset[RegionKind] = frozenset({"text"})

    def validate_body(self, spec: Spec, source: Source | None = None) -> list[str]:
        body, problems = parse_body(FlowBody, spec)
        if not isinstance(body, FlowBody):
            return problems
        ids = [*body.steps]
        for edge in [*body.edges, *(body.loops or [])]:
            ids += [edge.source, edge.target]
            if edge.label_id:
                ids.append(edge.label_id)
        problems += unknown_ids(spec, ids)
        steps = set(body.steps)
        problems += [
            f"edge {edge.source}->{edge.target} is not between two steps"
            for edge in body.edges
            if edge.source not in steps or edge.target not in steps
        ]
        return problems
