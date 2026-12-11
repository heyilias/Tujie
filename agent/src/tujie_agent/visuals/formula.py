"""The formula visual. Its `expression` is checked here and evaluated by mathjs in the app, so
no model output is ever run as code: the check parses it into a syntax tree (never evaluated)
and allows only numbers, declared variables, arithmetic and a short list of maths functions."""

from __future__ import annotations

import ast

from pydantic import BaseModel

from tujie_agent.contracts import (
    FormulaBody,
    RegionKind,
    Source,
    Spec,
)
from tujie_agent.visuals.base import parse_body, unknown_ids

FUNCTIONS = frozenset(
    {
        "sqrt",
        "exp",
        "log",
        "log10",
        "log2",
        "sin",
        "cos",
        "tan",
        "asin",
        "acos",
        "atan",
        "abs",
        "min",
        "max",
        "pow",
        "tanh",
        "sinh",
        "cosh",
        "floor",
        "ceil",
        "round",
        "sum",
    }
)
CONSTANTS = frozenset({"pi", "e", "PI", "E"})
_OPS = (ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Pow, ast.Mod, ast.USub, ast.UAdd)


def expression_problems(expression: str, symbols: set[str]) -> list[str]:
    """mathjs syntax ('^' is a power) checked against an allow-list."""
    try:
        tree = ast.parse(expression.replace("^", "**"), mode="eval")
    except SyntaxError as error:
        return [f"expression does not parse: {error.msg}"]
    problems: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Call):
            if not isinstance(node.func, ast.Name) or node.func.id not in FUNCTIONS:
                problems.append("expression calls a function that is not allowed")
            elif node.keywords:
                problems.append("expression uses keyword arguments")
        elif isinstance(node, ast.Name):
            if node.id not in symbols and node.id not in FUNCTIONS and node.id not in CONSTANTS:
                problems.append(f"expression uses '{node.id}', which is not a declared variable")
        elif isinstance(node, ast.Constant):
            if not isinstance(node.value, (int, float)) or isinstance(node.value, bool):
                problems.append("expression contains something other than numbers")
        elif not isinstance(node, (ast.Expression, ast.BinOp, ast.UnaryOp, ast.Load, *_OPS)):
            problems.append(f"expression contains {type(node).__name__}, which is not allowed")
    return sorted(set(problems))


class FormulaVisual:
    name: str = "formula"
    body_model: type[BaseModel] = FormulaBody
    prompt_file: str = "visuals/formula.v1.md"
    accepts: frozenset[RegionKind] = frozenset({"formula", "text"})

    def validate_body(self, spec: Spec, source: Source | None = None) -> list[str]:
        body, problems = parse_body(FormulaBody, spec)
        if not isinstance(body, FormulaBody):
            return problems
        ids = [v.element_id for v in body.variables]
        if body.result_element_id:
            ids.append(body.result_element_id)
        problems += unknown_ids(spec, ids)
        symbols = {v.symbol for v in body.variables}
        problems += expression_problems(body.expression, symbols)
        for v in body.variables:
            if not v.min <= v.default <= v.max or v.min == v.max:
                problems.append(f"variable {v.symbol}: needs min < max and default between them")
        if body.plot is not None and body.plot.x not in symbols:
            problems.append(f"plot.x '{body.plot.x}' is not a declared variable")
        return problems
