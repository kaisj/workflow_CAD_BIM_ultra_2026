"""Node catalog + connector status routes."""

from __future__ import annotations

from flask import Blueprint, current_app, jsonify, request

from app.core.errors import ValidationError

catalog_bp = Blueprint("catalog", __name__, url_prefix="/v1")


@catalog_bp.get("/nodes")
def list_nodes() -> tuple:
    registry = current_app.extensions["node_registry"]
    q = request.args.get("q", "")
    return jsonify({"nodes": registry.search(q)}), 200


@catalog_bp.get("/connectors")
def list_connectors() -> tuple:
    connectors = current_app.extensions["connectors"]
    return jsonify({
        "connectors": [
            {"id": c.connector_id, "available": c.is_available()}
            for c in connectors.values()
        ]
    }), 200


@catalog_bp.get("/connectors/autocad/status")
def autocad_status() -> tuple:
    cad = current_app.extensions["connectors"]["autocad"]
    return jsonify(cad.status(force=request.args.get("refresh") == "1")), 200


@catalog_bp.post("/connectors/autocad/select")
def autocad_select() -> tuple:
    body = request.get_json(silent=True) or {}
    port = body.get("port") or body.get("url")
    if port is None:
        raise ValidationError("Body requires 'port' or 'url'")
    cad = current_app.extensions["connectors"]["autocad"]
    try:
        return jsonify(cad.select_instance(port)), 200
    except Exception as err:  # noqa: BLE001 — bridge boundary
        raise ValidationError(str(err)) from err
