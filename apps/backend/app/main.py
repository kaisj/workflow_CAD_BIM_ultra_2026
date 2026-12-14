"""Composition root — wires ports to infrastructure, registers routes."""

from __future__ import annotations

import logging

from flask import Flask, jsonify

from app.core.config import Settings
from app.core.errors import AppError
from app.core.logging import configure_logging, new_request_id
from app.infrastructure.connectors.autocad.connector import AutoCADConnector
from app.infrastructure.persistence.workflow_repository import (
    SQLiteWorkflowRepository,
)
from app.infrastructure.serialization.json_serializer import JsonWorkflowSerializer
from app.nodes import build_registry
from app.routes.catalog import catalog_bp
from app.routes.executions import executions_bp
from app.routes.health import health_bp
from app.routes.workflows import workflows_bp
from app.services.execution_service import ExecutionManager

log = logging.getLogger("app")


def create_app(settings: Settings | None = None) -> Flask:
    settings = settings or Settings.from_env()
    configure_logging(settings.log_level)

    app = Flask(__name__)
    app.config["SETTINGS"] = settings
    app.extensions["workflow_serializer"] = JsonWorkflowSerializer()
    app.extensions["workflow_repository"] = SQLiteWorkflowRepository(
        _sqlite_path(settings.database_url)
    )

    # Workflow engine + connectors (composition root)
    connectors = {"autocad": AutoCADConnector()}
    app.extensions["connectors"] = connectors
    app.extensions["node_registry"] = build_registry()
    app.extensions["execution_manager"] = ExecutionManager(
        app.extensions["node_registry"], connectors
    )

    @app.before_request
    def _request_context():
        new_request_id()

    @app.errorhandler(AppError)
    def _app_error(err: AppError):
        log.warning("app_error", extra={"route": request_path()})
        return (
            jsonify({"error": {"code": err.code, "message": err.message}}),
            err.http_status,
        )

    app.register_blueprint(health_bp)
    app.register_blueprint(workflows_bp)
    app.register_blueprint(catalog_bp)
    app.register_blueprint(executions_bp)
    log.info("app_created", extra={"route": "startup"})
    return app


def _sqlite_path(url: str) -> str:
    return url.removeprefix("sqlite:///")


def request_path() -> str:
    from flask import request

    return request.path
