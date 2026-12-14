def test_health(client):
    resp = client.get("/v1/health")
    assert resp.status_code == 200
    body = resp.get_json()
    assert body["status"] == "ok"
    assert body["service"] == "kjl-autocad-automation-studio"


def test_workflow_roundtrip(client):
    wf = {"id": "wf-1", "name": "Test", "nodes": [], "connections": []}
    assert client.put("/v1/workflows/wf-1", json=wf).status_code == 200
    got = client.get("/v1/workflows/wf-1")
    assert got.status_code == 200
    assert got.get_json()["name"] == "Test"
    assert client.get("/v1/workflows/wf-1").get_json()["id"] == "wf-1"


def test_workflow_not_found(client):
    resp = client.get("/v1/workflows/missing")
    assert resp.status_code == 404
    assert resp.get_json()["error"]["code"] == "not_found"


def test_workflow_id_mismatch(client):
    resp = client.put("/v1/workflows/a", json={"id": "b", "name": "x"})
    assert resp.status_code == 422
    assert resp.get_json()["error"]["code"] == "validation_error"


def test_list_workflows(client):
    client.put("/v1/workflows/w1", json={"id": "w1", "name": "One"})
    client.put("/v1/workflows/w2", json={"id": "w2", "name": "Two"})
    body = client.get("/v1/workflows").get_json()
    assert set(body["workflows"]) == {"w1", "w2"}
