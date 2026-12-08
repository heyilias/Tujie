"""Generate Python and TypeScript types from contracts/ (the single source of truth).

Run from the repo root:  python scripts/codegen.py
CI runs it and fails if the generated files differ from what is committed.
"""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CONTRACTS = ROOT / "contracts"
PY_OUT = ROOT / "agent" / "src" / "tujie_agent" / "generated"
APP = ROOT / "app"


def run(cmd: list[str], cwd: Path) -> None:
    print("$", " ".join(cmd))
    subprocess.run(cmd, cwd=cwd, check=True, shell=sys.platform == "win32")


def python_models() -> None:
    staging = ROOT / ".codegen-contracts"
    shutil.rmtree(staging, ignore_errors=True)
    shutil.copytree(CONTRACTS, staging, ignore=shutil.ignore_patterns("fixtures"))
    shutil.rmtree(PY_OUT, ignore_errors=True)
    try:
        run(
            [
                "uv", "run", "--project", "agent", "datamodel-codegen",
                "--input", str(staging),
                "--input-file-type", "jsonschema",
                "--output", str(PY_OUT),
                "--output-model-type", "pydantic_v2.BaseModel",
                "--target-python-version", "3.11",
                "--use-standard-collections",
                "--use-union-operator",
                "--use-title-as-name",
                "--use-schema-description",
                "--use-field-description",
                "--field-constraints",
                "--collapse-root-models",
                "--formatters", "black", "isort",
                "--enum-field-as-literal", "all",
                "--use-double-quotes",
                "--disable-timestamp",
                "--custom-file-header", "# Generated from contracts/ by scripts/codegen.py. Do not edit.",
            ],
            cwd=ROOT,
        )
    finally:
        shutil.rmtree(staging, ignore_errors=True)
    for folder in [PY_OUT, *[p for p in PY_OUT.rglob("*") if p.is_dir()]]:
        (folder / "__init__.py").touch()


def typescript_types() -> None:
    run(["npm", "run", "--silent", "codegen"], cwd=APP)


if __name__ == "__main__":
    targets = set(sys.argv[1:]) or {"py", "ts"}
    if "py" in targets:
        python_models()
    if "ts" in targets:
        typescript_types()
