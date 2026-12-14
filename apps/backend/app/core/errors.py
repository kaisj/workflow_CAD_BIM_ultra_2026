"""Explicit error types for the backend."""

from __future__ import annotations


class AppError(Exception):
    """Base application error. `code` is a stable machine-readable identifier."""

    code = "internal_error"
    http_status = 500

    def __init__(self, message: str, *, details: dict | None = None) -> None:
        super().__init__(message)
        self.message = message
        self.details = details or {}


class ValidationError(AppError):
    code = "validation_error"
    http_status = 422


class NotFoundError(AppError):
    code = "not_found"
    http_status = 404


class ConnectorUnavailableError(AppError):
    code = "connector_unavailable"
    http_status = 503


class BridgeError(AppError):
    """Error returned by the AutoCAD bridge or its transport."""

    code = "bridge_error"
    http_status = 502
