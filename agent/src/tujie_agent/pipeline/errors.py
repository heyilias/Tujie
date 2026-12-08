"""Typed errors. Steps raise these; only fallback_policy decides what the user sees."""

from __future__ import annotations


class TuJieError(Exception):
    code = "internal"

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


class OcrEmptyError(TuJieError):
    code = "ocr_empty"


class UnsupportedContentError(TuJieError):
    code = "unsupported_content"


class ModelTimeoutError(TuJieError):
    code = "model_timeout"


class ModelUnavailableError(TuJieError):
    code = "model_unavailable"


class SpecInvalidError(TuJieError):
    code = "spec_invalid"


class UngroundedError(TuJieError):
    code = "ungrounded"


class ConfigError(TuJieError):
    code = "config"
