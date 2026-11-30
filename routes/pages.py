from flask import Blueprint, current_app, render_template, send_from_directory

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
    return render_template("admin.html")


@bp.get("/sw.js")
def service_worker():
    """Il service worker deve stare alla radice per controllare tutto il sito."""
    resp = send_from_directory(current_app.static_folder, "sw.js", mimetype="application/javascript")
    resp.headers["Cache-Control"] = "no-cache"
    return resp
