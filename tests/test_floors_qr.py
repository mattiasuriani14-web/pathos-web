# Scala e orientamento della planimetria (il nome del file è rimasto per semplicità).
def test_graph_includes_scale_and_orientation(client):
    f = client.get("/api/graph").get_json()["floors"][0]
    assert f["px_per_meter"] == 10 and f["north_offset_deg"] == 0


def test_floor_settings(admin):
    r = admin.patch("/api/admin/floors/1", json={"px_per_meter": 12.5, "north_offset_deg": -90})
    assert r.status_code == 200
    assert r.get_json()["px_per_meter"] == 12.5
    assert r.get_json()["north_offset_deg"] == 270        # -90 normalizzato
    f = admin.get("/api/graph").get_json()["floors"][0]
    assert f["px_per_meter"] == 12.5 and f["north_offset_deg"] == 270


def test_scale_from_real_width(admin):
    """Come fa la dashboard: scala = larghezza immagine in pixel / larghezza reale in metri."""
    floor = admin.get("/api/graph").get_json()["floors"][0]
    admin.patch("/api/admin/floors/1", json={"px_per_meter": floor["width"] / 50})   # edificio largo 50 m
    f = admin.get("/api/graph").get_json()["floors"][0]
    assert abs(f["width"] / f["px_per_meter"] - 50) < 1e-9


def test_floor_validation(admin):
    assert admin.patch("/api/admin/floors/1", json={"px_per_meter": 0}).status_code == 400
    assert admin.patch("/api/admin/floors/1", json={"px_per_meter": "abc"}).status_code == 400
    assert admin.patch("/api/admin/floors/1", json={}).status_code == 400
    assert admin.patch("/api/admin/floors/99", json={"px_per_meter": 5}).status_code == 404


def test_floor_requires_login(client):
    assert client.patch("/api/admin/floors/1", json={"px_per_meter": 5}).status_code == 401
