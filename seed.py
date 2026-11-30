"""Dati reali del Piano Terra, misurati sul posto IN PASSI.

Ogni tratto dice: da dove, verso dove, in che direzione (come nella pianta: N = in alto)
e quanti passi. Il programma ricostruisce da solo le coordinate di ogni punto.
Per correggere una misura basta cambiare un numero nella tabella TRATTI.
"""
from werkzeug.security import generate_password_hash

PASSO_M = 0.7      # lunghezza del passo usato per misurare (stesso valore predefinito della guida)
PX_PER_M = 20      # scala della planimetria piano0.svg: 20 pixel = 1 metro
NORD_DEG = 43      # bussola guardando il Fondo corridoio (l'alto della pianta): 43° NE, misurato il 24/11
MARGINE_M = 3      # spazio sopra e sotto i punti, nella planimetria
SCRITTE_M = 11     # spazio a sinistra e a destra per i nomi dei punti

# chiave: (nome, tipo, descrizione). Il primo "entrance" è la partenza predefinita della home.
PUNTI = {
    "m025": ("Ingresso M025", "entrance", "Ingresso principale"),
    "studio": ("Aula studio", "room", "Ingresso interno dell'aula studio"),
    "inc1": ("Incrocio 1", "corridor", None),
    "bagni_u": ("Bagni uomini", "service", None),
    "segreteria": ("Segreteria rappresentanti", "office", "Di fronte ai bagni uomini"),
    "ascensore": ("Ascensore P0", "elevator", None),
    "scale": ("Scale P0", "stairs", None),
    "inc2": ("Incrocio 2", "corridor", None),
    "macchinette": ("Macchinette", "service", "Distributori automatici"),
    "fontanella": ("Fontanella acqua", "service", None),
    "bagni_d": ("Bagni donne e disabili", "service", None),
    "p04": ("Aula P0.4", "room", None),
    "p05": ("Aula P0.5", "room", None),
    "fondo": ("Fondo corridoio", "corridor", None),
    "inc_studio": ("Incrocio aula studio", "corridor", None),
    "ing_studio": ("Ingresso esterno aula studio", "entrance", None),
    "angolo_studio": ("Angolo aula studio", "corridor", None),
    "ristoro": ("Ristoro studio", "service", None),
    "bagni_studio": ("Bagni studio", "service", None),
    "tavoli": ("Porta area ristoro", "corridor", None),   # in fondo: i QR già stampati non cambiano
}

# (da, a, direzione, passi) - i numeri della lista delle misure (24/11/2026)
TRATTI = [
    ("fondo", "p05", "S", 15),               # 1
    ("p05", "p04", "S", 28),                 # 2
    ("p04", "bagni_d", "S", 9),              # 3
    ("bagni_d", "fontanella", "S", 3),       # 4
    ("fontanella", "inc2", "S", 6),          # 5
    ("inc2", "macchinette", "S", 4),         # 6
    ("inc2", "ascensore", "E", 8),           # 7
    ("ascensore", "scale", "S", 3),          # 8 (ricontrollato: le scale sono quasi di fronte, 2-3 passi)
    ("ascensore", "inc1", "E", 12),          # 9
    ("inc1", "bagni_u", "N", 9),             # 10 (misurati 6: l'incrocio è 3 passi più in basso, prova sul posto)
    ("bagni_u", "segreteria", "E", 1),       # 11 di fronte: si attraversa il corridoio
    ("inc1", "studio", "S", 24),             # 12 (misurati 27: idem, il totale fino ai bagni non cambia)
    ("studio", "m025", "S", 8),              # 13
    ("studio", "inc_studio", "O", 7),        # 14
    ("inc_studio", "ing_studio", "S", 8),    # 15 misurati 4: portato a 8 per avere i due ingressi
                                             #    esterni sulla stessa facciata (come l'Ingresso M025)
    # Aula studio: dall'incrocio davanti all'ingresso esterno si va verso il ristoro fino a metà
    # strada (5 passi), poi si sale nel passaggio tra i tavoli fino alla porta dell'area ristoro.
    ("inc_studio", "angolo_studio", "O", 5),     # 16
    ("angolo_studio", "tavoli", "N", 11),        # 17 fino alla porta dell'area ristoro (misurati 14:
                                                 #    -3 passi come l'Incrocio 1, DA VERIFICARE sul posto)
    ("tavoli", "ristoro", "N", 1),               #    1 passo e sei dentro l'area ristoro
    ("ristoro", "bagni_studio", "N", 5),         # 18 dritto fino ai bagni
]

DIREZIONI = {"N": (0, -1), "S": (0, 1), "E": (1, 0), "O": (-1, 0)}   # y cresce verso il basso


def posizioni_in_metri():
    """Parte dal primo punto e segue i tratti: ogni punto = punto precedente + passi x direzione."""
    pos = {TRATTI[0][0]: (0.0, 0.0)}
    da_fare = list(TRATTI)
    while da_fare:
        for t in list(da_fare):
            a, b, d, passi = t
            if a in pos:
                dx, dy = DIREZIONI[d]
                pos[b] = (pos[a][0] + dx * passi * PASSO_M, pos[a][1] + dy * passi * PASSO_M)
                da_fare.remove(t)
    # sposta tutto in modo che l'origine (0,0) sia in alto a sinistra, con un margine
    min_x = min(x for x, _ in pos.values())
    min_y = min(y for _, y in pos.values())
    return {k: (x - min_x + SCRITTE_M, y - min_y + MARGINE_M) for k, (x, y) in pos.items()}


def dimensioni_in_metri():
    pos = posizioni_in_metri()
    return (max(x for x, _ in pos.values()) + SCRITTE_M,
            max(y for _, y in pos.values()) + MARGINE_M)


def create_admin(db, username, password):
    db.execute(
        "INSERT INTO users (username, password_hash) VALUES (?, ?)",
        (username, generate_password_hash(password)),
    )
    db.commit()


def seed_data(db):
    larg_m, alt_m = dimensioni_in_metri()
    cur = db.execute(
        "INSERT INTO floors (name, image_path, width, height, px_per_meter, north_offset_deg)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        ("Piano Terra", "img/piano0.svg", round(larg_m * PX_PER_M), round(alt_m * PX_PER_M), PX_PER_M, NORD_DEG),
    )
    floor = cur.lastrowid

    pos = posizioni_in_metri()
    ids = {}
    for key, (name, typ, desc) in PUNTI.items():
        x, y = pos[key]
        cur = db.execute(
            "INSERT INTO nodes (floor_id, name, type, x, y, description) VALUES (?, ?, ?, ?, ?, ?)",
            (floor, name, typ, x * PX_PER_M, y * PX_PER_M, desc),   # nel database: pixel
        )
        ids[key] = cur.lastrowid

    for a, b, _, passi in TRATTI:
        db.execute(
            "INSERT INTO edges (from_node, to_node, weight) VALUES (?, ?, ?)",
            (ids[a], ids[b], passi * PASSO_M * PX_PER_M),
        )
    db.commit()
