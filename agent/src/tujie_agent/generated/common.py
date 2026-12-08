# Generated from contracts/ by scripts/codegen.py. Do not edit.

from __future__ import annotations

from typing import Any

from pydantic import Field, RootModel


class Common(RootModel[Any]):
    root: Any = Field(..., title="Common")
    """
    Small types shared by every other contract.
    """
