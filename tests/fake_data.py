"""Piccolo grafo finto usato SOLO dai test (numeri tondi, risultati facili da verificare)."""


def seed_fake_data(db):
    floor = db.execute(
        "INSERT INTO floors (name, image_path, width, height) VALUES (?, ?, ?, ?)",
        ("Piano Test", "img/piano0.svg", 1000, 600),
    ).lastrowid
    nodes = [  # id 1..7
        ("Ingresso", "entrance", 100, 300), ("Corridoio A", "corridor", 300, 300),
        ("Corridoio B", "corridor", 600, 300), ("Aula 1", "room", 300, 150),
        ("Aula 2", "room", 600, 150), ("Laboratorio Reti", "room", 900, 300),
        ("Studio Prof. Rossi", "office", 600, 450),
    ]
    for name, typ, x, y in nodes:
        db.execute("INSERT INTO nodes (floor_id, name, type, x, y) VALUES (?, ?, ?, ?, ?)",
                   (floor, name, typ, x, y))
    for a, b in [(1, 2), (2, 3), (2, 4), (3, 5), (3, 6), (3, 7)]:
        (x1, y1), (x2, y2) = nodes[a - 1][2:], nodes[b - 1][2:]
        db.execute("INSERT INTO edges (from_node, to_node, weight) VALUES (?, ?, ?)",
                   (a, b, ((x1 - x2) ** 2 + (y1 - y2) ** 2) ** 0.5))
    db.commit()
