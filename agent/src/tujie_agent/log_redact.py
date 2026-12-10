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
        # Each argument is cleaned where it is, so the record keeps its shape: uvicorn's access
        # formatter unpacks exactly its five (client, method, path, version, status).
        if isinstance(record.args, tuple) and record.args:
            record.args = tuple(redact(a) if isinstance(a, str) else a for a in record.args)
        if isinstance(record.msg, str):
            record.msg = redact(record.msg)
        return True


def uvicorn_log_config() -> dict[str, Any]:
    """uvicorn's own logging setup, with the filter on both of its handlers."""
    from uvicorn.config import LOGGING_CONFIG

    config = copy.deepcopy(LOGGING_CONFIG)
    config.setdefault("filters", {})["redact_token"] = {"()": RedactToken}
    for handler in config["handlers"].values():
        handler.setdefault("filters", []).append("redact_token")
    return config
