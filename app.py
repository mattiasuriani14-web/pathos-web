import os

import click
from flask import Flask, jsonify, render_template, request
from werkzeug.exceptions import HTTPException

import db
import seed
from config import Config

ERROR_MESSAGES = {
    400: "Richiesta non valida", 401: "Autenticazione richiesta", 403: "Accesso negato",
    404: "Risorsa non trovata", 405: "Metodo non consentito", 413: "Contenuto troppo grande",
    429: "Troppe richieste", 500: "Errore interno del server",
}


def _load_secret_key(instance_path):
    """SECRET_KEY: variabile d'ambiente, altrimenti file instance/secret_key (creato una volta).

    Una chiave casuale a ogni avvio ti sloggherebbe a ogni riavvio del server (anche con
    --debug, che riavvia a ogni modifica). Il file sta in instance/, escluso da git.
    """
    key = os.environ.get("SECRET_KEY")
    if key:
        return key
    path = os.path.join(instance_path, "secret_key")
    try:
        with open(path, encoding="utf-8") as f:
            saved = f.read().strip()
        if saved:
            return saved
    except FileNotFoundError:
        pass
    key = os.urandom(32).hex()
    with open(path, "w", encoding="utf-8") as f:
        f.write(key)
    try:
        os.chmod(path, 0o600)   # su Windows viene ignorato
    except OSError:
        pass
    return key


def create_app(test_config=None, instance_path=None):
    app = Flask(__name__, instance_relative_config=True, instance_path=instance_path)
    app.config.from_object(Config)
    app.config["DATABASE"] = os.path.join(app.instance_path, "pathos.db")
    os.makedirs(app.instance_path, exist_ok=True)
    if not (test_config and "SECRET_KEY" in test_config):
        app.config["SECRET_KEY"] = _load_secret_key(app.instance_path)
    if test_config:
        app.config.update(test_config)

    app.teardown_appcontext(db.close_db)

    from routes import api_admin, api_feedback, api_map, auth, pages
    for module in (pages, auth, api_map, api_feedback, api_admin):
        app.register_blueprint(module.bp)

    app.extensions["login_throttle"] = auth.LoginThrottle(
        max_failures=app.config.get("LOGIN_MAX_FAILURES", 5),
        window_s=app.config.get("LOGIN_WINDOW_S", 300),
    )
    # Limiti per le scritture pubbliche (segnalazioni e percorsi), per indirizzo IP.
    app.extensions["report_limit"] = api_feedback.RateLimit(app.config.get("REPORTS_PER_10MIN", 5), 600)
    app.extensions["trip_limit"] = api_feedback.RateLimit(app.config.get("TRIPS_PER_10MIN", 30), 600)

    # ── errori: JSON per le API, pagina del sito per il resto ─────────────
    # (in modalità debug le eccezioni non gestite arrivano comunque al debugger di Flask)
    @app.errorhandler(HTTPException)
    def http_error(e):
        code = e.code or 500
        if request.path.startswith("/api/"):
            return jsonify(error=ERROR_MESSAGES.get(code, e.name)), code
        message = "Pagina non trovata" if code == 404 else ERROR_MESSAGES.get(code, e.name)
        return render_template("error.html", code=code, message=message), code

    # ── header di sicurezza su ogni risposta ──────────────────────────────
    @app.after_request
    def security_headers(resp):
        resp.headers["X-Content-Type-Options"] = "nosniff"
        resp.headers["X-Frame-Options"] = "DENY"
        resp.headers["Referrer-Policy"] = "same-origin"
        return resp

    # ── comandi da terminale ──────────────────────────────────────────────
    @app.cli.command("init-db")
    def init_db_cmd():
        """Crea (o azzera) le tabelle."""
        db.init_db()
        click.echo("Database inizializzato.")

    @app.cli.command("seed")
    def seed_cmd():
        """Inserisce i dati reali del Piano Terra."""
        seed.seed_data(db.get_db())
        click.echo("Dati del Piano Terra inseriti.")

    @app.cli.command("create-admin")
    @click.argument("username")
    @click.password_option()
    def create_admin_cmd(username, password):
        """Crea un utente admin (la password non finisce mai nel repository)."""
        seed.create_admin(db.get_db(), username, password)
        click.echo(f"Admin '{username}' creato.")

    return app


if __name__ == "__main__":
    create_app().run(debug=True)
