import math
import sqlite3

from flask import Blueprint, jsonify, request

from db import get_db
from routes.auth import login_required

bp = Blueprint("api_admin", __name__, url_prefix="/api/admin")

NODE_TYPES = {"room", "office", "service", "corridor", "stairs", "elevator", "entrance"}
# Whitelist: i nomi di colonna nelle UPDATE vengono SOLO da qui (mai dall'input).
NODE_FIELDS = ("floor_id", "name", "type", "x", "y", "description", "contact", "enabled")
EDGE_FIELDS = ("weight", "enabled")


@bp.before_request
@login_required
def _protect_all():
    """Ogni route di questo blueprint richiede il login."""


def _json():
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else None


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def _validate_node(data, partial):
    errors = {}
    if not partial:
        for f in ("floor_id", "name", "x", "y"):
            if f not in data:
                errors[f] = "obbligatorio"
    if "name" in data and not (isinstance(data["name"], str) and data["name"].strip()):
        errors["name"] = "stringa non vuota"
    if "type" in data and data["type"] not in NODE_TYPES:
        errors["type"] = f"uno tra {sorted(NODE_TYPES)}"
    for f in ("x", "y"):
        if f in data and not _num(data[f]):
            errors[f] = "numero"
    if "floor_id" in data and not isinstance(data["floor_id"], int):
        errors["floor_id"] = "intero"
    if "enabled" in data and data["enabled"] not in (0, 1, True, False):
        errors["enabled"] = "booleano"
    return errors


def _clean(data, fields):
    out = {k: data[k] for k in fields if k in data}
    if "enabled" in out:
        out["enabled"] = int(bool(out["enabled"]))
    if isinstance(out.get("name"), str):
        out["name"] = out["name"].strip()
    return out


def _bad(errors):
    return jsonify(error="Dati non validi", fields=errors), 400


# ───────────────────────── PIANI (scala e orientamento) ─────────────────────────
@bp.patch("/floors/<int:floor_id>")
def update_floor(floor_id):
    data = _json()
    if not data:
        return _bad({"body": "JSON richiesto"})
    errors = {}
    if "px_per_meter" in data and not (_num(data["px_per_meter"]) and 0 < data["px_per_meter"] <= 10000):
        errors["px_per_meter"] = "numero maggiore di 0 (max 10000)"
    if "north_offset_deg" in data and not _num(data["north_offset_deg"]):
        errors["north_offset_deg"] = "numero (gradi)"
    if errors:
        return _bad(errors)
    fields = {k: data[k] for k in ("px_per_meter", "north_offset_deg") if k in data}
    if not fields:
        return _bad({"body": "nessun campo modificabile"})
    if "north_offset_deg" in fields:
        fields["north_offset_deg"] = fields["north_offset_deg"] % 360   # -90 diventa 270
    db = get_db()
    sets = ", ".join(f"{k} = ?" for k in fields)
    cur = db.execute(f"UPDATE floors SET {sets} WHERE id = ?", (*fields.values(), floor_id))
    db.commit()
    if cur.rowcount == 0:
        return jsonify(error="Piano non trovato"), 404
    row = db.execute("SELECT * FROM floors WHERE id = ?", (floor_id,)).fetchone()
    return jsonify(dict(row))


# ───────────────────────── NODI ─────────────────────────
def _refresh_auto_weights(db, node_id, old_x, old_y):
    """Dopo lo spostamento di un nodo ricalcola il peso degli archi collegati.

    Si aggiornano solo gli archi "automatici" (peso = distanza geometrica PRIMA dello
    spostamento). Un peso impostato a mano dall'admin (es. una scala da evitare) resta com'è.
    """
    rows = db.execute(
        """SELECT e.id, e.weight, e.from_node, e.to_node,
                  a.x AS ax, a.y AS ay, b.x AS bx, b.y AS by
           FROM edges e JOIN nodes a ON a.id = e.from_node JOIN nodes b ON b.id = e.to_node
           WHERE e.from_node = ? OR e.to_node = ?""",
        (node_id, node_id),
    ).fetchall()
    for e in rows:
        a_old = (old_x, old_y) if e["from_node"] == node_id else (e["ax"], e["ay"])
        b_old = (old_x, old_y) if e["to_node"] == node_id else (e["bx"], e["by"])
        old_len = math.hypot(a_old[0] - b_old[0], a_old[1] - b_old[1])
        if abs(e["weight"] - old_len) < 0.01:
            new_len = math.hypot(e["ax"] - e["bx"], e["ay"] - e["by"]) or 1.0
            db.execute("UPDATE edges SET weight = ? WHERE id = ?", (new_len, e["id"]))


@bp.get("/nodes")
def list_nodes():
    rows = get_db().execute("SELECT * FROM nodes ORDER BY floor_id, name").fetchall()
    return jsonify([dict(r) for r in rows])


@bp.post("/nodes")
def create_node():
    data = _json()
    if data is None:
        return _bad({"body": "JSON richiesto"})
    errors = _validate_node(data, partial=False)
    if errors:
        return _bad(errors)
    node = {"type": "room", **_clean(data, NODE_FIELDS)}
    cols = ", ".join(node)
    marks = ", ".join("?" for _ in node)
    db = get_db()
    try:
        cur = db.execute(f"INSERT INTO nodes ({cols}) VALUES ({marks})", tuple(node.values()))
        db.commit()
    except sqlite3.IntegrityError:
        return _bad({"floor_id": "piano inesistente"})
    row = db.execute("SELECT * FROM nodes WHERE id = ?", (cur.lastrowid,)).fetchone()
    return jsonify(dict(row)), 201


@bp.patch("/nodes/<int:node_id>")
def update_node(node_id):
    data = _json()
    if not data:
        return _bad({"body": "JSON richiesto"})
    errors = _validate_node(data, partial=True)
    if errors:
        return _bad(errors)
    fields = _clean(data, NODE_FIELDS)
    if not fields:
        return _bad({"body": "nessun campo modificabile"})
    db = get_db()
    old = db.execute("SELECT x, y FROM nodes WHERE id = ?", (node_id,)).fetchone()
    sets = ", ".join(f"{k} = ?" for k in fields)
    try:
        cur = db.execute(f"UPDATE nodes SET {sets} WHERE id = ?", (*fields.values(), node_id))
        if cur.rowcount and old is not None and ("x" in fields or "y" in fields):
            _refresh_auto_weights(db, node_id, old["x"], old["y"])
        db.commit()
    except sqlite3.IntegrityError:
        db.rollback()
        return _bad({"floor_id": "piano inesistente"})
    if cur.rowcount == 0:
        return jsonify(error="Nodo non trovato"), 404
    row = db.execute("SELECT * FROM nodes WHERE id = ?", (node_id,)).fetchone()
    return jsonify(dict(row))


@bp.delete("/nodes/<int:node_id>")
def delete_node(node_id):
    db = get_db()
    cur = db.execute("DELETE FROM nodes WHERE id = ?", (node_id,))  # archi in cascade
    db.commit()
    if cur.rowcount == 0:
        return jsonify(error="Nodo non trovato"), 404
    return "", 204


# ───────────────────────── ARCHI ─────────────────────────
@bp.get("/edges")
def list_edges():
    rows = get_db().execute(
        """SELECT e.*, a.name AS from_name, b.name AS to_name
           FROM edges e JOIN nodes a ON a.id = e.from_node
                        JOIN nodes b ON b.id = e.to_node
           ORDER BY e.id"""
    ).fetchall()
    return jsonify([dict(r) for r in rows])


@bp.post("/edges")
def create_edge():
    data = _json()
    if data is None:
        return _bad({"body": "JSON richiesto"})
    a, b = data.get("from_node"), data.get("to_node")
    if not (isinstance(a, int) and isinstance(b, int)) or a == b:
        return _bad({"from_node/to_node": "due id interi e distinti"})
    db = get_db()
    na = db.execute("SELECT x, y FROM nodes WHERE id = ?", (a,)).fetchone()
    nb = db.execute("SELECT x, y FROM nodes WHERE id = ?", (b,)).fetchone()
    if na is None or nb is None:
        return _bad({"from_node/to_node": "nodo inesistente"})
    # archi non orientati: (a,b) e (b,a) sono lo stesso collegamento
    dup = db.execute(
        "SELECT 1 FROM edges WHERE (from_node=? AND to_node=?) OR (from_node=? AND to_node=?)",
        (a, b, b, a),
    ).fetchone()
    if dup:
        return jsonify(error="Arco già esistente"), 409
    weight = data.get("weight")
    if weight is None:
        weight = math.hypot(na["x"] - nb["x"], na["y"] - nb["y"]) or 1.0
    if not _num(weight) or weight <= 0:
        return _bad({"weight": "numero > 0"})
    cur = db.execute(
        "INSERT INTO edges (from_node, to_node, weight, enabled) VALUES (?, ?, ?, ?)",
        (a, b, weight, int(bool(data.get("enabled", True)))),
    )
    db.commit()
    row = db.execute("SELECT * FROM edges WHERE id = ?", (cur.lastrowid,)).fetchone()
    return jsonify(dict(row)), 201


@bp.patch("/edges/<int:edge_id>")
def update_edge(edge_id):
    data = _json()
    if not data:
        return _bad({"body": "JSON richiesto"})
    errors = {}
    if "weight" in data and not (_num(data["weight"]) and data["weight"] > 0):
        errors["weight"] = "numero > 0"
    if "enabled" in data and data["enabled"] not in (0, 1, True, False):
        errors["enabled"] = "booleano"
    if errors:
        return _bad(errors)
    fields = _clean(data, EDGE_FIELDS)
    if not fields:
        return _bad({"body": "nessun campo modificabile"})
    db = get_db()
    sets = ", ".join(f"{k} = ?" for k in fields)
    cur = db.execute(f"UPDATE edges SET {sets} WHERE id = ?", (*fields.values(), edge_id))
    db.commit()
    if cur.rowcount == 0:
        return jsonify(error="Arco non trovato"), 404
    row = db.execute("SELECT * FROM edges WHERE id = ?", (edge_id,)).fetchone()
    return jsonify(dict(row))


@bp.delete("/edges/<int:edge_id>")
def delete_edge(edge_id):
    db = get_db()
    cur = db.execute("DELETE FROM edges WHERE id = ?", (edge_id,))
    db.commit()
    if cur.rowcount == 0:
        return jsonify(error="Arco non trovato"), 404
    return "", 204


# ───────────────────────── SEGNALAZIONI ─────────────────────────
REPORT_STATUSES = ("nuova", "in_corso", "risolta")


@bp.get("/reports")
def list_reports():
    """Elenco segnalazioni, le più recenti prima. ?status=nuova|in_corso|risolta per filtrare."""
    status = request.args.get("status")
    if status is not None and status not in REPORT_STATUSES:
        return _bad({"status": f"uno tra {list(REPORT_STATUSES)}"})
    sql = """SELECT r.*, n.name AS node_name, n.enabled AS node_enabled
             FROM reports r LEFT JOIN nodes n ON n.id = r.node_id"""
    args = ()
    if status:
        sql += " WHERE r.status = ?"
        args = (status,)
    rows = get_db().execute(sql + " ORDER BY r.created_at DESC, r.id DESC", args).fetchall()
    return jsonify([dict(r) for r in rows])


@bp.patch("/reports/<int:report_id>")
def update_report(report_id):
    data = _json()
    if not data or data.get("status") not in REPORT_STATUSES:
        return _bad({"status": f"uno tra {list(REPORT_STATUSES)}"})
    db = get_db()
    cur = db.execute("UPDATE reports SET status = ?, updated_at = datetime('now') WHERE id = ?",
                     (data["status"], report_id))
    db.commit()
    if cur.rowcount == 0:
        return jsonify(error="Segnalazione non trovata"), 404
    row = db.execute("SELECT * FROM reports WHERE id = ?", (report_id,)).fetchone()
    return jsonify(dict(row))


@bp.delete("/reports/<int:report_id>")
def delete_report(report_id):
    db = get_db()
    cur = db.execute("DELETE FROM reports WHERE id = ?", (report_id,))
    db.commit()
    if cur.rowcount == 0:
        return jsonify(error="Segnalazione non trovata"), 404
    return "", 204


# ───────────────────────── STATISTICHE (dashboard) ─────────────────────────
@bp.get("/stats")
def stats():
    """Numeri per la dashboard: stato della mappa, segnalazioni aperte, uso della guida."""
    db = get_db()
    one = lambda sql: db.execute(sql).fetchone()[0]   # noqa: E731
    # Ultimi 7 giorni, compreso oggi, anche quelli senza percorsi (0).
    days = db.execute(
        """WITH RECURSIVE d(n) AS (SELECT 6 UNION ALL SELECT n - 1 FROM d WHERE n > 0)
           SELECT date('now', '-' || n || ' days') AS day,
                  (SELECT COUNT(*) FROM trips t WHERE date(t.created_at) = date('now', '-' || n || ' days')) AS trips
           FROM d"""
    ).fetchall()
    top = db.execute(
        """SELECT n.id, n.name, COUNT(*) AS trips
           FROM trips t JOIN nodes n ON n.id = t.to_node
           GROUP BY n.id ORDER BY trips DESC, n.name LIMIT 5"""
    ).fetchall()
    return jsonify(
        nodes=one("SELECT COUNT(*) FROM nodes"),
        nodes_off=one("SELECT COUNT(*) FROM nodes WHERE enabled = 0"),
        edges=one("SELECT COUNT(*) FROM edges"),
        edges_off=one("SELECT COUNT(*) FROM edges WHERE enabled = 0"),
        reports_open=one("SELECT COUNT(*) FROM reports WHERE status <> 'risolta'"),
        reports_new=one("SELECT COUNT(*) FROM reports WHERE status = 'nuova'"),
        trips_total=one("SELECT COUNT(*) FROM trips"),
        trips_7d=sum(d["trips"] for d in days),
        trips_by_day=[dict(d) for d in days],
        top_destinations=[dict(r) for r in top],
    )
