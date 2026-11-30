import os

MARKERS = {"leaflet.js": "1.9.4", "leaflet.css": ".leaflet-container", "html5-qrcode.min.js": "Html5Qrcode"}


def test_vendor_files_are_present_and_genuine():
    """static/vendor/ deve contenere le librerie vere (non pagine di errore scaricate per sbaglio)."""
    for name, marker in MARKERS.items():
        path = os.path.join("static", "vendor", name)
        assert os.path.isfile(path), f"manca {path}: vedi le istruzioni di download"
        with open(path, encoding="utf-8", errors="ignore") as f:
            assert marker in f.read(), f"{name} non sembra il file originale"


def test_pages_use_local_libraries(client):
    for page in ("/", "/guida"):
        html = client.get(page).get_data(as_text=True)
        assert "unpkg.com" not in html, page
        assert "/static/vendor/html5-qrcode.min.js" in html, page
    # Leaflet serve solo all'admin (posizionare i nodi): le pagine pubbliche non lo caricano
    assert "leaflet" not in client.get("/").get_data(as_text=True)


def test_admin_uses_local_leaflet(admin):
    assert "/static/vendor/leaflet.js" in admin.get("/admin").get_data(as_text=True)


def test_service_worker_precaches_libraries(client):
    sw = client.get("/sw.js").get_data(as_text=True)
    assert '"/static/vendor/html5-qrcode.min.js"' in sw
