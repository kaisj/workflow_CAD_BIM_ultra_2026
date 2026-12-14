"""Health endpoint — used by Electron main for backend lifecycle checks."""

from __future__ import annotations

import platform
from flask import Blueprint, jsonify

health_bp = Blueprint("health", __name__, url_prefix="/v1")


@health_bp.get("/health")
def health() -> tuple:
    return jsonify(
        {
            "status": "ok",
            "service": "kjl-autocad-automation-studio",
            "version": "0.1.0",
            "python": platform.python_version(),
        }
    ), 200
