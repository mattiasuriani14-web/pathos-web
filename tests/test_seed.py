"""Controlli sui dati reali di seed.py: errori qui = percorsi sbagliati in demo."""
import db as dbmod
import seed
from app import create_app


def _graph(tmp_path):
    app = create_app({"TESTING": True, "DATABASE": str(tmp_path / "real.db"), "SECRET_KEY": "k"})
    with app.app_context():
        dbmod.init_db()
        seed.seed_data(dbmod.get_db())
    return app.test_client().get("/api/graph").get_json()


def test_every_place_is_reachable_from_main_entrance(tmp_path):
    g = _graph(tmp_path)
    adj = {n["id"]: set() for n in g["nodes"]}
    for e in g["edges"]:
        adj[e["from_node"]].add(e["to_node"]); adj[e["to_node"]].add(e["from_node"])
    start = next(n["id"] for n in g["nodes"] if n["type"] == "entrance")
    seen, todo = {start}, [start]
    while todo:
        for m in adj[todo.pop()] - seen:
            seen.add(m); todo.append(m)
    assert seen == set(adj), "ci sono punti non collegati"


def test_main_entrance_is_default_start(tmp_path):
    g = _graph(tmp_path)
    assert next(n for n in g["nodes"] if n["type"] == "entrance")["name"] == "Ingresso M025"


def test_scale_and_names(tmp_path):
    g = _graph(tmp_path)
    assert g["floors"][0]["px_per_meter"] == seed.PX_PER_M
    assert g["floors"][0]["north_offset_deg"] == 43          # bussola verso il Fondo corridoio
    names = [n["name"] for n in g["nodes"]]
    assert len(names) == len(set(names)), "nomi duplicati"
    assert all(a in seed.PUNTI and b in seed.PUNTI for a, b, *_ in seed.TRATTI)
    assert set(seed.posizioni_in_metri()) == set(seed.PUNTI), "ogni punto deve avere una posizione"


def test_lengths_match_measured_steps(tmp_path):
    """La lunghezza di ogni collegamento = passi misurati x lunghezza del passo."""
    g = _graph(tmp_path)
    ppm = g["floors"][0]["px_per_meter"]
    lengths = sorted(round(e["weight"] / ppm, 2) for e in g["edges"])
    assert lengths == sorted(round(p * seed.PASSO_M, 2) for *_, p in seed.TRATTI)
    # esempio: Fondo -> Aula P0.5 = 15 passi = 10,5 m
    n = {x["name"]: x for x in g["nodes"]}
    assert abs((n["Aula P0.5"]["y"] - n["Fondo corridoio"]["y"]) / ppm - 10.5) < 1e-9


def test_ristoro_is_reached_only_through_aula_studio():
    """Dal ristoro non si passa al corridoio sopra (è chiuso): si entra solo dall'aula studio."""
    zona = {"ristoro", "bagni_studio"}
    for a, b, *_ in seed.TRATTI:
        if {a, b} & zona:
            assert {a, b} <= zona | {"tavoli"}, (a, b)


def test_outside_entrances_are_on_the_same_facade():
    pos = seed.posizioni_in_metri()
    assert abs(pos["m025"][1] - pos["ing_studio"][1]) < 1e-9


def test_no_two_places_in_the_same_spot():
    """Due punti sovrapposti sulla mappa vogliono dire una misura sbagliata (es. bagni studio = scale)."""
    import itertools, math
    pos = seed.posizioni_in_metri()
    for (a, pa), (b, pb) in itertools.combinations(pos.items(), 2):
        assert math.dist(pa, pb) >= 0.5, (a, b)
