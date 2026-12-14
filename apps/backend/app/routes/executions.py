"""Execution job routes — submit, poll status, cancel."""

from __future__ import annotations

from flask import Blueprint, current_app, jsonify, request

from app.core.errors import NotFoundError, ValidationError

executions_bp = Blueprint("executions", __name__, url_prefix="/v1/executions")


@executions_bp.post("")
def submit_execution() -> tuple:
    body = request.get_json(silent=True)
    if not isinstance(body, dict):
        raise ValidationError("Body must be a JSON object")
    workflow = body.get("workflow")
    if not isinstance(workflow, dict):
        raise ValidationError("Body requires a 'workflow' object")
    mode = body.get("mode", "manual")
    if mode not in ("manual", "auto", "simulation", "batch"):
        raise ValidationError(f"Invalid mode '{mode}'")
    manager = current_app.extensions["execution_manager"]
    job_id = manager.submit(workflow, mode=mode, params=body.get("params") or {})
    return jsonify({"job_id": job_id, "status": "queued"}), 202


@executions_bp.get("")
def list_executions() -> tuple:
    manager = current_app.extensions["execution_manager"]
    return jsonify({"jobs": manager.list_jobs()}), 200


@executions_bp.get("/<job_id>")
def get_execution(job_id: str) -> tuple:
    manager = current_app.extensions["execution_manager"]
    status = manager.status(job_id)
    if status is None:
        raise NotFoundError(f"Execution job '{job_id}' not found")
    return jsonify(status), 200


@executions_bp.post("/<job_id>/cancel")
def cancel_execution(job_id: str) -> tuple:
    manager = current_app.extensions["execution_manager"]
    if not manager.cancel(job_id):
        raise ValidationError("Job not found or already finished")
    return jsonify({"job_id": job_id, "status": "cancelling"}), 200
