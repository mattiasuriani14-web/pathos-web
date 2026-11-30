import math


def _edge(admin, a, b):
    edges = admin.get("/api/admin/edges").get_json()
    return next(e for e in edges if {e["from_node"], e["to_node"]} == {a, b})


# ── i pesi seguono lo spostamento dei nodi ──
def test_moving_node_updates_auto_edge_weights(admin):
    assert _edge(admin, 2, 4)["weight"] == 150           # Corridoio A (300,300) - Aula 1 (300,150)
    admin.patch("/api/admin/nodes/4", json={"y": 50})
    assert _edge(admin, 2, 4)["weight"] == 250           # ora la distanza è 250
    g = admin.get("/api/graph").get_json()
    assert any(e["weight"] == 250 for e in g["edges"])    # e l'A* lato client vede il nuovo peso


def test_moving_node_updates_all_its_edges(admin):
    admin.patch("/api/admin/nodes/3", json={"x": 700})    # Corridoio B ha 4 archi
    for other in (2, 5, 6, 7):
        e = _edge(admin, 3, other)
        n = {n["id"]: n for n in admin.get("/api/admin/nodes").get_json()}
        expected = math.hypot(n[3]["x"] - n[other]["x"], n[3]["y"] - n[other]["y"])
        assert abs(e["weight"] - expected) < 1e-6


def test_custom_weight_is_kept_when_node_moves(admin):
    eid = _edge(admin, 3, 7)["id"]
    admin.patch(f"/api/admin/edges/{eid}", json={"weight": 999})   # peso deciso a mano
    admin.patch("/api/admin/nodes/7", json={"y": 500})
    assert _edge(admin, 3, 7)["weight"] == 999


def test_renaming_node_does_not_touch_weights(admin):
    before = admin.get("/api/admin/edges").get_json()
    admin.patch("/api/admin/nodes/4", json={"name": "Aula Magna"})
    assert admin.get("/api/admin/edges").get_json() == [
        {**e, "to_name": "Aula Magna"} if e["to_node"] == 4 else e for e in before]


# ── chiave delle sessioni ──
def test_secret_key_is_persistent(tmp_path):
    import os
    from app import create_app
    os.environ.pop("SECRET_KEY", None)
    a = create_app({"TESTING": True}, instance_path=str(tmp_path))
    b = create_app({"TESTING": True}, instance_path=str(tmp_path))   # "riavvio" del server
    assert a.config["SECRET_KEY"] == b.config["SECRET_KEY"]
    assert len(a.config["SECRET_KEY"]) >= 32
    assert (tmp_path / "secret_key").exists()


def test_secret_key_from_environment(tmp_path):
    import os
    from app import create_app
    os.environ["SECRET_KEY"] = "dall-ambiente"
    try:
        app = create_app({"TESTING": True}, instance_path=str(tmp_path))
        assert app.config["SECRET_KEY"] == "dall-ambiente"
        assert not (tmp_path / "secret_key").exists()
    finally:
        os.environ.pop("SECRET_KEY", None)
