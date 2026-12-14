"""Workflow persistence routes — versioned contract /v1."""

from __future__ import annotations

from flask import Blueprint, current_app, jsonify, request

from app.core.errors import NotFoundError, ValidationError

workflows_bp = Blueprint("workflows", __name__, url_prefix="/v1/workflows")


@workflows_bp.get("")
def list_workflows() -> tuple:
    repo = current_app.extensions["workflow_repository"]
    return jsonify({"workflows": repo.list_ids()}), 200


@workflows_bp.get("/<workflow_id>")
def get_workflow(workflow_id: str) -> tuple:
    repo = current_app.extensions["workflow_repository"]
    wf = repo.load(workflow_id)
    if wf is None:
        raise NotFoundError(f"Workflow '{workflow_id}' not found")
    return jsonify(wf), 200


@workflows_bp.put("/<workflow_id>")
def put_workflow(workflow_id: str) -> tuple:
    body = request.get_json(silent=True)
    if not isinstance(body, dict) or not body.get("id"):
        raise ValidationError("Body must be a workflow object with an 'id'")
    if body["id"] != workflow_id:
        raise ValidationError("Body 'id' does not match URL workflow_id")
    repo = current_app.extensions["workflow_repository"]
    repo.save(body)
    return jsonify({"id": workflow_id, "saved": True}), 200
