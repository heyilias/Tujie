"""Keeps the app's token out of the server log: uvicorn prints request paths, and the stream and
audio URLs carry `?token=` (a WebSocket cannot send a header from the browser)."""

from __future__ import annotations

import copy
import logging
import re
from typing import Any

_TOKEN = re.compile(r"(token=)[^&\s\"']+", re.IGNORECASE)


def redact(text: str) -> str:
    return _TOKEN.sub(r"\1***", text)


class RedactToken(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        message = record.getMessage()
        clean = redact(message)
        if clean != message:
            record.msg, record.args = clean, ()
        return True


def uvicorn_log_config() -> dict[str, Any]:
    """uvicorn's own logging setup, with the filter on both of its handlers."""
    from uvicorn.config import LOGGING_CONFIG

    config = copy.deepcopy(LOGGING_CONFIG)
    config.setdefault("filters", {})["redact_token"] = {"()": RedactToken}
    for handler in config["handlers"].values():
        handler.setdefault("filters", []).append("redact_token")
    return config
