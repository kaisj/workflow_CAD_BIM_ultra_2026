"""Execution job API tests."""

import time


def _wait_job(client, job_id, timeout=10):
    deadline = time.time() + timeout
    while time.time() < deadline:
        resp = client.get(f"/v1/executions/{job_id}")
        body = resp.get_json()
        if body["status"] in ("success", "error", "cancelled"):
            return body
        time.sleep(0.05)
    raise AssertionError("job did not finish")


def test_submit_and_poll_execution(client):
    workflow = {
        "id": "w1", "name": "w", "format_version": "1.0",
        "nodes": [
            {"node_id": "v", "type": "core.value",
             "position": {"x": 0, "y": 0}, "parameters": {"value": 5}},
            {"node_id": "l", "type": "core.list.length",
             "position": {"x": 0, "y": 0}},
        ],
        "connections": [{
            "id": "c1",
            "source": {"node_id": "v", "port": "value"},
            "target": {"node_id": "l", "port": "list"},
        }],
    }
    resp = client.post("/v1/executions", json={"workflow": workflow, "mode": "manual"})
    assert resp.status_code == 202
    job_id = resp.get_json()["job_id"]

    done = _wait_job(client, job_id)
    # value=5 is not sizable → list.length errors; check engine reported it
    states = {r["node_id"]: r["state"] for r in done["results"]}
    assert states["v"] == "success"
    assert states["l"] == "error"
    assert done["status"] == "error"


def test_nodes_catalog(client):
    resp = client.get("/v1/nodes")
    assert resp.status_code == 200
    types = {n["type"] for n in resp.get_json()["nodes"]}
    assert "core.math" in types
    assert "cad.document.state" in types


def test_connectors_status(client):
    resp = client.get("/v1/connectors/autocad/status")
    assert resp.status_code == 200
    body = resp.get_json()
    assert "connected" in body
    assert body["connected"] is False  # no AutoCAD in test env


def test_execution_validation(client):
    assert client.post("/v1/executions", json={}).status_code == 422
    assert client.post("/v1/executions", json={"workflow": {}, "mode": "bogus"}).status_code == 422
    assert client.get("/v1/executions/nope").status_code == 404
