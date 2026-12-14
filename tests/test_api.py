# ── pubblico ──
def test_graph_is_public(client):
    data = client.get("/api/graph").get_json()
    assert len(data["floors"]) == 1
    assert len(data["nodes"]) == 7 and len(data["edges"]) == 6


def test_search(client):
    names = [r["name"] for r in client.get("/api/search?q=aula").get_json()["results"]]
    assert names == ["Aula 1", "Aula 2"]


def test_search_excludes_corridors(client):
    assert client.get("/api/search?q=corridoio").get_json()["results"] == []


def test_search_wildcard_is_escaped(client):
    assert client.get("/api/search?q=%25").get_json()["results"] == []


# ── auth ──
def test_admin_api_requires_login(client):
    assert client.get("/api/admin/nodes").status_code == 401
    assert client.post("/api/admin/nodes", json={}).status_code == 401
    assert client.delete("/api/admin/nodes/1").status_code == 401


def test_admin_page_redirects(client):
    r = client.get("/admin")
    assert r.status_code == 302 and "/login" in r.headers["Location"]


def test_login_wrong_password(client):
    r = client.post("/api/auth/login", json={"username": "admin", "password": "x"})
    assert r.status_code == 401


def test_logout(admin):
    assert admin.post("/api/auth/logout").status_code == 200
    assert admin.get("/api/admin/nodes").status_code == 401
    r = admin.get("/admin")                       # la pagina admin rimanda al login
    assert r.status_code == 302 and "/login" in r.headers["Location"]


def test_admin_page_shows_user_and_logout(admin):
    r = admin.get("/admin")
    html = r.get_data(as_text=True)
    assert 'id="logout-btn"' in html and "admin" in html
    assert r.headers["Cache-Control"] == "no-store"   # niente pagina admin dalla cache dopo il logout


# ── CRUD nodi ──
def test_node_crud(admin):
    r = admin.post("/api/admin/nodes", json={"floor_id": 1, "name": "Aula 3", "x": 10, "y": 20})
    assert r.status_code == 201
    nid = r.get_json()["id"]

    r = admin.patch(f"/api/admin/nodes/{nid}", json={"name": "Aula 3B", "contact": "x@y.it"})
    assert r.get_json()["name"] == "Aula 3B"

    assert admin.delete(f"/api/admin/nodes/{nid}").status_code == 204
    assert admin.delete(f"/api/admin/nodes/{nid}").status_code == 404


def test_node_validation(admin):
    r = admin.post("/api/admin/nodes", json={"floor_id": 1, "name": "", "x": "a", "y": 1})
    assert r.status_code == 400
    r = admin.post("/api/admin/nodes", json={"floor_id": 99, "name": "X", "x": 1, "y": 1})
    assert r.status_code == 400


def test_disabled_node_hidden_from_graph(admin):
    admin.patch("/api/admin/nodes/4", json={"enabled": False})  # Aula 1
    data = admin.get("/api/graph").get_json()
    assert all(n["id"] != 4 for n in data["nodes"])
    assert all(4 not in (e["from_node"], e["to_node"]) for e in data["edges"])


# ── CRUD archi ──
def test_edge_crud(admin):
    r = admin.post("/api/admin/edges", json={"from_node": 4, "to_node": 5})
    assert r.status_code == 201
    eid = r.get_json()["id"]
    assert r.get_json()["weight"] == 300  # distanza calcolata

    assert admin.post("/api/admin/edges", json={"from_node": 5, "to_node": 4}).status_code == 409

    r = admin.patch(f"/api/admin/edges/{eid}", json={"enabled": False})
    assert r.get_json()["enabled"] == 0
    assert admin.delete(f"/api/admin/edges/{eid}").status_code == 204


def test_disabled_edge_hidden_from_graph(admin):
    admin.patch("/api/admin/edges/1", json={"enabled": False})
    ids = [e["id"] for e in admin.get("/api/graph").get_json()["edges"]]
    assert 1 not in ids


def test_cascade_delete_node_removes_edges(admin):
    admin.delete("/api/admin/nodes/2")  # Corridoio A
    edges = admin.get("/api/admin/edges").get_json()
    assert all(2 not in (e["from_node"], e["to_node"]) for e in edges)
