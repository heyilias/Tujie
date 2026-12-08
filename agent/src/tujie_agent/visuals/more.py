"""The visual types beyond flow and text_card. Each checks what its JSON schema can't: that the
body refers to real elements, and (for table and code) to real cells and lines of the Source."""

from __future__ import annotations

from pydantic import BaseModel

from tujie_agent.contracts import (
    CodeTraceBody,
    ComparisonBody,
    ConceptMapBody,
    RegionKind,
    Source,
    Spec,
    StepperBody,
    TableBody,
    TimelineBody,
)
from tujie_agent.visuals.base import find_region, parse_body, unknown_ids


class StepperVisual:
    name: str = "stepper"
    body_model: type[BaseModel] = StepperBody
    prompt_file: str = "visuals/stepper.v1.md"
    accepts: frozenset[RegionKind] = frozenset({"text", "code"})

    def validate_body(self, spec: Spec, source: Source | None = None) -> list[str]:
        body, problems = parse_body(StepperBody, spec)
        if not isinstance(body, StepperBody):
            return problems
        return problems + unknown_ids(spec, [step.element_id for step in body.steps])


class ConceptMapVisual:
    name: str = "concept_map"
    body_model: type[BaseModel] = ConceptMapBody
    prompt_file: str = "visuals/concept_map.v1.md"
    accepts: frozenset[RegionKind] = frozenset({"text"})

    def validate_body(self, spec: Spec, source: Source | None = None) -> list[str]:
        body, problems = parse_body(ConceptMapBody, spec)
        if not isinstance(body, ConceptMapBody):
            return problems
        ids = [*body.nodes, *([body.center] if body.center else [])]
        for edge in body.edges:
            ids += [edge.source, edge.target, *([edge.relation_id] if edge.relation_id else [])]
        problems += unknown_ids(spec, ids)
        nodes = set(body.nodes)
        problems += [
            f"edge {e.source}->{e.target} is not between two nodes"
            for e in body.edges
            if e.source not in nodes or e.target not in nodes
        ]
        if body.center and body.center not in nodes:
            problems.append(f"center '{body.center}' is not a node")
        return problems


class TimelineVisual:
    name: str = "timeline"
    body_model: type[BaseModel] = TimelineBody
    prompt_file: str = "visuals/timeline.v1.md"
    accepts: frozenset[RegionKind] = frozenset({"text", "table"})

    def validate_body(self, spec: Spec, source: Source | None = None) -> list[str]:
        body, problems = parse_body(TimelineBody, spec)
        if not isinstance(body, TimelineBody):
            return problems
        return problems + unknown_ids(spec, [event.element_id for event in body.events])


class ComparisonVisual:
    name: str = "comparison"
    body_model: type[BaseModel] = ComparisonBody
    prompt_file: str = "visuals/comparison.v1.md"
    accepts: frozenset[RegionKind] = frozenset({"text", "table"})

    def validate_body(self, spec: Spec, source: Source | None = None) -> list[str]:
        body, problems = parse_body(ComparisonBody, spec)
        if not isinstance(body, ComparisonBody):
            return problems
        ids = [*body.items]
        for dimension in body.dimensions:
            ids += [dimension.name_id, *dimension.values]
        return problems + unknown_ids(spec, ids)


class TableVisual:
    name: str = "table"
    body_model: type[BaseModel] = TableBody
    prompt_file: str = "visuals/table.v1.md"
    accepts: frozenset[RegionKind] = frozenset({"table"})

    def validate_body(self, spec: Spec, source: Source | None = None) -> list[str]:
        body, problems = parse_body(TableBody, spec)
        if not isinstance(body, TableBody):
            return problems
        ids = [focus.element_id for focus in body.focus] + list(body.insights or [])
        problems += unknown_ids(spec, ids)
        region, found = find_region(source, body.region, "table")
        problems += found
        if region is not None and region.cells is not None:
            cells = region.cells
            for focus in body.focus:
                for cell in focus.cells:
                    row, col = cell.root
                    if row >= len(cells) or col >= len(cells[row]):
                        problems.append(
                            f"focus {focus.element_id}: cell [{row}, {col}] is not in the table"
                        )
        return problems


class CodeTraceVisual:
    name: str = "code_trace"
    body_model: type[BaseModel] = CodeTraceBody
    prompt_file: str = "visuals/code_trace.v1.md"
    accepts: frozenset[RegionKind] = frozenset({"code"})

    def validate_body(self, spec: Spec, source: Source | None = None) -> list[str]:
        body, problems = parse_body(CodeTraceBody, spec)
        if not isinstance(body, CodeTraceBody):
            return problems
        problems += unknown_ids(spec, [step.element_id for step in body.steps])
        region, found = find_region(source, body.region, "code")
        problems += found
        count = len(region.lines or []) if region is not None else None
        for step in body.steps:
            if step.from_line > step.to_line:
                problems.append(f"step {step.element_id}: from_line is after to_line")
            elif count is not None and step.to_line > count:
                problems.append(
                    f"step {step.element_id}: line {step.to_line} is past the end ({count})"
                )
        return problems
