import threading
import time
from collections import deque
from functools import wraps

from flask import Blueprint, current_app, jsonify, redirect, request, session, url_for
from werkzeug.security import check_password_hash

from db import get_db

bp = Blueprint("auth", __name__)

_now = time.monotonic   # sostituibile nei test (orologio finto)


class LoginThrottle:
    """Blocca un utente dopo troppi login falliti (difesa dalla forza bruta).

    Conta i fallimenti degli ultimi `window_s` secondi; un login riuscito azzera il contatore.
    Sta in memoria: si azzera al riavvio del server.
    """

    def __init__(self, max_failures=5, window_s=300):
        self.max_failures, self.window = max_failures, window_s
        self._fails = {}                       # utente -> istanti dei tentativi falliti
        self._lock = threading.Lock()

    def retry_after(self, username):
        """Secondi da aspettare (0 = via libera)."""
        now = _now()
        with self._lock:
            dq = self._fails.get(username)
            while dq and now - dq[0] >= self.window:     # dimentica i tentativi scaduti
                dq.popleft()
            if dq and len(dq) >= self.max_failures:
                return int(dq[0] + self.window - now) + 1
            return 0

    def fail(self, username):
        with self._lock:
            self._fails.setdefault(username, deque()).append(_now())

    def success(self, username):
        with self._lock:
            self._fails.pop(username, None)


def login_required(view):
    """Protegge pagine (redirect al login) e API (401 JSON)."""
    @wraps(view)
    def wrapped(*args, **kwargs):
        # Il cookie da solo non basta: l'utente deve esistere ancora (es. dopo init-db non esiste più).
        if "user_id" in session and get_db().execute(
                "SELECT 1 FROM users WHERE id = ?", (session["user_id"],)).fetchone() is None:
            session.clear()
        if "user_id" not in session:
            if request.path.startswith("/api/"):
                return jsonify(error="Autenticazione richiesta"), 401
            return redirect(url_for("pages.login", next=request.path))
        return view(*args, **kwargs)
    return wrapped


@bp.post("/api/auth/login")
def login():
    # get_json richiede Content-Type: application/json -> un form cross-site
    # non può inviarlo senza preflight CORS (protezione CSRF di base).
    data = request.get_json(silent=True) or {}
    username = str(data.get("username", "")).strip()
    password = str(data.get("password", ""))

    throttle = current_app.extensions["login_throttle"]
    who = username.lower()[:80]
    wait = throttle.retry_after(who)
    if wait:
        resp = jsonify(error=f"Troppi tentativi falliti: riprova tra {wait} secondi", retry_after=wait)
        resp.status_code = 429
        resp.headers["Retry-After"] = str(wait)
        return resp

    user = get_db().execute(
        "SELECT id, username, password_hash FROM users WHERE username = ?",
        (username,),
    ).fetchone()

    if user is None or not check_password_hash(user["password_hash"], password):
        throttle.fail(who)
        return jsonify(error="Credenziali non valide"), 401

    throttle.success(who)
    session.clear()
    session["user_id"] = user["id"]
    return jsonify(ok=True, username=user["username"])


@bp.post("/api/auth/logout")
def logout():
    session.clear()
    return jsonify(ok=True)
