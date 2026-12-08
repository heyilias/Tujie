"""Run the agent service: `uv run python -m tujie_agent` (from the agent/ folder)."""

from __future__ import annotations

import logging
import os
import secrets

import uvicorn

from tujie_agent.api import create_app
from tujie_agent.config import load_settings
from tujie_agent.container import build_container
from tujie_agent.log_redact import uvicorn_log_config


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
    settings = load_settings()
    token = os.environ.get("TUJIE_TOKEN") or secrets.token_urlsafe(24)
    if "TUJIE_TOKEN" not in os.environ:
        print(f"TUJIE_TOKEN={token}  (set it in .env so the app can connect)")
    app = create_app(build_container(settings), token)
    uvicorn.run(
        app,
        host=settings.server.host,
        port=settings.server.port,
        log_level="info",
        log_config=uvicorn_log_config(),
    )


if __name__ == "__main__":
    main()
