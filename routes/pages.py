from flask import Blueprint, current_app, make_response, render_template, send_from_directory, session

from db import get_db

from routes.auth import login_required

bp = Blueprint("pages", __name__)


@bp.get("/")
def index():
    return render_template("home.html")


@bp.get("/guida")
def guida():
    return render_template("guida.html")


@bp.get("/login")
def login():
    return render_template("login.html")


@bp.get("/admin")
@login_required
def admin():
    user = get_db().execute("SELECT username FROM users WHERE id = ?", (session["user_id"],)).fetchone()
    resp = make_response(render_template("admin.html", username=user["username"]))
    # Dopo il logout, il tasto "indietro" non deve mostrare la pagina admin salvata dal browser.
    resp.headers["Cache-Control"] = "no-store"
    return resp


@bp.get("/sw.js")
def service_worker():
    """Il service worker deve stare alla radice per controllare tutto il sito."""
    resp = send_from_directory(current_app.static_folder, "sw.js", mimetype="application/javascript")
    resp.headers["Cache-Control"] = "no-cache"
    return resp
