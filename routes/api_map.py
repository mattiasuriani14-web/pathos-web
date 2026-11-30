from flask import Blueprint, jsonify, request

from db import get_db

bp = Blueprint("api_map", __name__, url_prefix="/api")


def _rows(rows):
    return [dict(r) for r in rows]


def _like(q):
    esc = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{esc}%"


@bp.get("/graph")
def graph():
    """Tutto ciò che serve all'A* lato client: piani, nodi e archi ATTIVI."""
    db = get_db()
    floors = db.execute("SELECT * FROM floors ORDER BY id").fetchall()
    nodes = db.execute("SELECT * FROM nodes WHERE enabled = 1 ORDER BY id").fetchall()
    edges = db.execute(
        """SELECT e.* FROM edges e
           JOIN nodes a ON a.id = e.from_node AND a.enabled = 1
           JOIN nodes b ON b.id = e.to_node   AND b.enabled = 1
           WHERE e.enabled = 1 ORDER BY e.id"""
    ).fetchall()
    return jsonify(floors=_rows(floors), nodes=_rows(nodes), edges=_rows(edges))


@bp.get("/search")
def search():
    """Ricerca aule/uffici/rubrica. Senza ?q= restituisce l'elenco completo."""
    q = request.args.get("q", "").strip()[:80]
    pattern = _like(q)
    rows = get_db().execute(
        """SELECT n.id, n.name, n.type, n.description, n.contact,
                  n.x, n.y, n.floor_id, f.name AS floor_name
           FROM nodes n JOIN floors f ON f.id = n.floor_id
           WHERE n.enabled = 1 AND n.type <> 'corridor'
             AND (n.name LIKE ? ESCAPE '\\'
               OR n.description LIKE ? ESCAPE '\\'
               OR n.contact LIKE ? ESCAPE '\\')
           ORDER BY n.name LIMIT 50""",
        (pattern, pattern, pattern),
    ).fetchall()
    return jsonify(results=_rows(rows))
