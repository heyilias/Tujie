from __future__ import annotations

import logging

from tujie_agent.log_redact import RedactToken, redact, uvicorn_log_config


def test_the_token_never_reaches_the_log() -> None:
    line = '127.0.0.1:5 - "WebSocket /stream/r1?token=s3cr3t-Value_x" [accepted]'
    assert redact(line) == '127.0.0.1:5 - "WebSocket /stream/r1?token=***" [accepted]'
    assert redact("/audio/a.wav?x=1&token=abc&y=2") == "/audio/a.wav?x=1&token=***&y=2"


def test_the_filter_rewrites_formatted_access_lines() -> None:
    record = logging.LogRecord(
        "uvicorn.access",
        logging.INFO,
        __file__,
        1,
        '%s - "%s %s"',
        ("ip", "GET", "/a?token=zz"),
        None,
    )
    assert RedactToken().filter(record)
    assert record.getMessage() == 'ip - "GET /a?token=***"'


def test_both_uvicorn_handlers_carry_the_filter() -> None:
    config = uvicorn_log_config()
    assert all("redact_token" in h["filters"] for h in config["handlers"].values())
