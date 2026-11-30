import os


class Config:
    # La chiave delle sessioni viene scelta in app.py (variabile d'ambiente SECRET_KEY
    # oppure file instance/secret_key, creato al primo avvio e mai nel repository).
    SECRET_KEY = None
    SESSION_COOKIE_HTTPONLY = True
    SESSION_COOKIE_SAMESITE = "Lax"
    # Metti True quando servi il sito in HTTPS (deploy / tunnel).
    SESSION_COOKIE_SECURE = os.environ.get("COOKIE_SECURE") == "1"
