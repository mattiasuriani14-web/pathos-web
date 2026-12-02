"""Segnalazioni (pubbliche -> workflow admin) e statistiche della dashboard."""


def _report(client, **kw):
    return client.post("/api/reports", json={"category": "chiuso", **kw})


# ── pubblico ──
def test_report_is_created_as_new(client):
    r = _report(client, node_id=1, note="  porta chiusa  ")
    assert r.status_code == 201 and r.get_json()["status"] == "nuova"


def test_report_validation(client):
    assert client.post("/api/reports", json={"category": "boh"}).status_code == 400
    assert _report(client, node_id=999).status_code == 400
    assert _report(client, note="x" * 301).status_code == 400
    assert client.post("/api/reports", data="category=chiuso").status_code == 400   # solo JSON


def test_report_rate_limit(client):
    codes = [_report(client).status_code for _ in range(6)]
    assert codes[:5] == [201] * 5 and codes[5] == 429


def test_trip_logging(client):
    assert client.post("/api/trips", json={"from_node": 1, "to_node": 2}).status_code == 201
    assert client.post("/api/trips", json={"from_node": 1, "to_node": 999}).status_code == 400


def test_public_cannot_read_reports(client):
    assert client.get("/api/admin/reports").status_code == 401
    assert client.get("/api/admin/stats").status_code == 401
    assert client.patch("/api/admin/reports/1", json={"status": "risolta"}).status_code == 401


# ── admin: workflow ──
def test_report_workflow(admin):
    rid = _report(admin, node_id=1, note="porta chiusa").get_json()["id"]
    rows = admin.get("/api/admin/reports").get_json()
    assert rows[0]["id"] == rid and rows[0]["note"] == "porta chiusa" and rows[0]["node_name"]
    assert admin.patch(f"/api/admin/reports/{rid}", json={"status": "in_corso"}).get_json()["status"] == "in_corso"
    assert admin.patch(f"/api/admin/reports/{rid}", json={"status": "boh"}).status_code == 400
    admin.patch(f"/api/admin/reports/{rid}", json={"status": "risolta"})
    assert admin.get("/api/admin/reports?status=risolta").get_json()[0]["id"] == rid
    assert admin.get("/api/admin/reports?status=nuova").get_json() == []
    assert admin.delete(f"/api/admin/reports/{rid}").status_code == 204
    assert admin.delete(f"/api/admin/reports/{rid}").status_code == 404


def test_report_survives_node_deletion(admin):
    _report(admin, node_id=2)
    admin.delete("/api/admin/nodes/2")
    assert admin.get("/api/admin/reports").get_json()[0]["node_id"] is None


# ── admin: statistiche ──
def test_stats(admin):
    for _ in range(3):
        admin.post("/api/trips", json={"from_node": 1, "to_node": 2})
    admin.post("/api/trips", json={"from_node": 1, "to_node": 3})
    _report(admin)
    admin.patch("/api/admin/edges/1", json={"enabled": False})
    s = admin.get("/api/admin/stats").get_json()
    assert s["nodes"] == 7 and s["edges"] == 6 and s["edges_off"] == 1
    assert s["reports_open"] == 1 and s["reports_new"] == 1
    assert s["trips_total"] == 4 and s["trips_7d"] == 4
    assert len(s["trips_by_day"]) == 7 and s["trips_by_day"][-1]["trips"] == 4
    assert s["top_destinations"][0]["id"] == 2 and s["top_destinations"][0]["trips"] == 3
