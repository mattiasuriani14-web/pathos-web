import routes.auth as auth_mod

GOOD = {"username": "admin", "password": "secret123"}


def _bad(client, user="admin"):
    return client.post("/api/auth/login", json={"username": user, "password": "sbagliata"})


# ── header di sicurezza ──
def test_security_headers_on_pages_and_api(client):
    for path in ("/", "/api/graph", "/static/css/theme.css"):
        h = client.get(path).headers
        assert h["X-Content-Type-Options"] == "nosniff", path
        assert h["X-Frame-Options"] == "DENY", path
        assert h["Referrer-Policy"] == "same-origin", path


# ── blocco dopo troppi login falliti ──
def test_login_locks_after_repeated_failures(client):
    for _ in range(5):
        assert _bad(client).status_code == 401
    r = _bad(client)
    assert r.status_code == 429
    assert int(r.headers["Retry-After"]) > 0
    assert r.get_json()["error"].startswith("Troppi tentativi")
    # durante il blocco anche la password giusta viene rifiutata
    assert client.post("/api/auth/login", json=GOOD).status_code == 429


def test_login_unlocks_after_window(client):
    t = [1000.0]
    real = auth_mod._now
    auth_mod._now = lambda: t[0]
    try:
        for _ in range(5):
            _bad(client)
        assert _bad(client).status_code == 429
        t[0] += 301                                            # passa la finestra di 5 minuti
        assert client.post("/api/auth/login", json=GOOD).status_code == 200
    finally:
        auth_mod._now = real


def test_successful_login_resets_counter(client):
    for _ in range(4):
        _bad(client)
    assert client.post("/api/auth/login", json=GOOD).status_code == 200
    for _ in range(4):
        assert _bad(client).status_code == 401                 # non ancora bloccato


def test_lock_is_per_user(client):
    for _ in range(5):
        _bad(client, "admin")
    assert _bad(client, "admin").status_code == 429
    assert _bad(client, "mario").status_code == 401            # un altro utente non è bloccato


# ── pagine di errore ──
def test_html_404_page(client):
    r = client.get("/pagina-che-non-esiste")
    assert r.status_code == 404
    html = r.get_data(as_text=True)
    assert "Pagina non trovata" in html and "Torna alla home" in html


def test_api_errors_are_json(client):
    r = client.get("/api/non-esiste")
    assert r.status_code == 404 and r.get_json() == {"error": "Risorsa non trovata"}
    r = client.delete("/api/graph")
    assert r.status_code == 405 and r.get_json() == {"error": "Metodo non consentito"}


def test_session_of_deleted_user_is_rejected(app, admin):
    """Dopo init-db l'utente del cookie non esiste più: deve richiedere di nuovo il login."""
    import db as dbmod
    with app.app_context():
        dbmod.get_db().execute("DELETE FROM users")
        dbmod.get_db().commit()
    assert admin.get("/api/admin/nodes").status_code == 401
    r = admin.get("/admin")
    assert r.status_code == 302 and "/login" in r.headers["Location"]
