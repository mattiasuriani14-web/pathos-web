"""API pubbliche di "ritorno" dalla guida: segnalazioni e percorsi avviati.

Sono le uniche scritture permesse senza login, quindi: solo JSON, campi in whitelist,
testi corti e un limite di richieste per indirizzo IP.
"""
import threading
import time
from collections import deque

from flask import Blueprint, current_app, jsonify, request

from db import get_db

bp = Blueprint("api_feedback", __name__, url_prefix="/api")

REPORT_CATEGORIES = {"chiuso", "bloccato", "indicazione", "altro"}
NOTE_MAX = 300
_now = time.monotonic


class RateLimit:
    """Al massimo `max_hits` richieste per chiave negli ultimi `window_s` secondi (in memoria)."""

    def __init__(self, max_hits, window_s):
        self.max_hits, self.window = max_hits, window_s
        self._hits = {}
        self._lock = threading.Lock()

    def allow(self, key):
        now = _now()
        with self._lock:
            dq = self._hits.setdefault(key, deque())
            while dq and now - dq[0] >= self.window:
                dq.popleft()
            if len(dq) >= self.max_hits:
                return False
            dq.append(now)
            return True


def _client():
    return request.remote_addr or "?"


def _too_many():
    return jsonify(error="Troppe richieste: riprova tra qualche minuto"), 429


def _node_exists(db, node_id):
    return isinstance(node_id, int) and not isinstance(node_id, bool) and db.execute(
        "SELECT 1 FROM nodes WHERE id = ?", (node_id,)).fetchone() is not None


@bp.post("/reports")
def create_report():
    """Segnalazione dalla guida: {category, node_id?, note?}."""
    if not current_app.extensions["report_limit"].allow(_client()):
        return _too_many()
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify(error="Dati non validi", fields={"body": "JSON richiesto"}), 400
    errors = {}
    category = data.get("category")
    if category not in REPORT_CATEGORIES:
        errors["category"] = f"uno tra {sorted(REPORT_CATEGORIES)}"
    note = data.get("note")
    if note is not None:
        if not isinstance(note, str):
            errors["note"] = "testo"
        elif len(note.strip()) > NOTE_MAX:
            errors["note"] = f"massimo {NOTE_MAX} caratteri"
    db = get_db()
    node_id = data.get("node_id")
    if node_id is not None and not _node_exists(db, node_id):
        errors["node_id"] = "punto inesistente"
    if errors:
        return jsonify(error="Dati non validi", fields=errors), 400
    note = (note or "").strip() or None
    cur = db.execute("INSERT INTO reports (node_id, category, note) VALUES (?, ?, ?)",
                     (node_id, category, note))
    db.commit()
    return jsonify(id=cur.lastrowid, status="nuova"), 201


@bp.post("/trips")
def create_trip():
    """Percorso avviato: {from_node, to_node, avoid_stairs?}. Solo per le statistiche."""
    if not current_app.extensions["trip_limit"].allow(_client()):
        return _too_many()
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify(error="Dati non validi", fields={"body": "JSON richiesto"}), 400
    db = get_db()
    a, b = data.get("from_node"), data.get("to_node")
    if not (_node_exists(db, a) and _node_exists(db, b)):
        return jsonify(error="Dati non validi", fields={"from_node/to_node": "punti inesistenti"}), 400
    db.execute("INSERT INTO trips (from_node, to_node, avoid_stairs) VALUES (?, ?, ?)",
               (a, b, int(bool(data.get("avoid_stairs")))))
    db.commit()
    return jsonify(ok=True), 201
