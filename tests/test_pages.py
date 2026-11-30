def test_public_pages(client):
    for path in ("/", "/login", "/guida"):
        assert client.get(path).status_code == 200, path


def test_search_page_is_gone(client):
    assert client.get("/search").status_code == 404


def test_admin_page_after_login(admin):
    r = admin.get("/admin")
    assert r.status_code == 200 and b"node-form" in r.data


def test_service_worker_from_root(client):
    r = client.get("/sw.js")
    assert r.status_code == 200
    assert "javascript" in r.content_type
    assert r.headers["Cache-Control"] == "no-cache"


def test_pwa_assets(client):
    assert client.get("/static/manifest.json").status_code == 200
    assert client.get("/static/img/icon-192.png").status_code == 200
    assert client.get("/static/img/icon-512.png").status_code == 200


def test_sw_never_caches_private_routes(client):
    sw = client.get("/sw.js").get_data(as_text=True)
    for p in ("/api/admin", "/api/auth", "/admin", "/login"):
        assert f'"{p}"' in sw


def test_all_referenced_static_files_exist(client):
    """Ogni script/css citato nei template deve esistere (evita 404 in demo)."""
    import re
    for page in ("/", "/login", "/guida"):
        html = client.get(page).get_data(as_text=True)
        for src in re.findall(r'(?:src|href)="(/static/[^"]+)"', html):
            assert client.get(src).status_code == 200, f"{page} -> {src}"


def test_service_worker_shell_files_exist(client):
    """Se un file della lista precache non esiste, l'installazione del SW fallisce."""
    import re
    sw = client.get("/sw.js").get_data(as_text=True)
    shell = sw.split("const SHELL = [")[1].split("];")[0]
    for path in re.findall(r'"(/[^"]*)"', shell):
        assert client.get(path).status_code == 200, path


def test_js_element_ids_exist_in_templates(admin):
    """Ogni getElementById/$("id") usato da un JS deve esistere nell'HTML della sua pagina."""
    import re
    pairs = {
        "/": ("home.js",),
        "/login": ("login.js",),
        "/guida": ("guida.js",),
        "/admin": ("admin.js",),
    }
    for page, scripts in pairs.items():
        html = admin.get(page).get_data(as_text=True)
        for name in scripts:
            js = open(f"static/js/{name}").read()
            ids = set(re.findall(r'(?:\$|getElementById)\("([\w-]+)"\)', js))
            for i in ids:
                assert f'id="{i}"' in html, f"{name}: id '{i}' manca in {page}"
