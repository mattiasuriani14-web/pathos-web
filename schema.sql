-- PathOS (versione miniatura) - schema SQLite
-- CONVENZIONE COORDINATE: x, y in pixel sulla planimetria, origine in ALTO
-- A SINISTRA (come il canvas). La conversione verso Leaflet (CRS.Simple)
-- si fa UNA sola volta, lato client:  latlng = [floor.height - y, x]

PRAGMA foreign_keys = ON;

DROP TABLE IF EXISTS edges;
DROP TABLE IF EXISTS nodes;
DROP TABLE IF EXISTS floors;
DROP TABLE IF EXISTS users;

CREATE TABLE users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL
);

CREATE TABLE floors (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL,
    image_path TEXT,                 -- es. 'img/piano0.png' sotto /static
    width      INTEGER NOT NULL,     -- dimensioni in pixel dell'immagine
    height     INTEGER NOT NULL,
    px_per_meter     REAL NOT NULL DEFAULT 10 CHECK (px_per_meter > 0), -- scala della planimetria
    north_offset_deg REAL NOT NULL DEFAULT 0   -- di quanti gradi (orari) l'ALTO dell'immagine e' ruotato dal Nord
);

CREATE TABLE nodes (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    floor_id    INTEGER NOT NULL REFERENCES floors(id) ON DELETE CASCADE,
    name        TEXT NOT NULL,
    type        TEXT NOT NULL DEFAULT 'room'
                CHECK (type IN ('room','office','service','corridor','stairs','elevator','entrance')),
    x           REAL NOT NULL,
    y           REAL NOT NULL,
    description TEXT,
    contact     TEXT,                -- rubrica: docente / email / interno
    enabled     INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1))
);

CREATE TABLE edges (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    from_node INTEGER NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
    to_node   INTEGER NOT NULL REFERENCES nodes(id) ON DELETE CASCADE,
    weight    REAL NOT NULL CHECK (weight > 0),
    enabled   INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
    CHECK (from_node <> to_node),
    UNIQUE (from_node, to_node)
);

CREATE INDEX idx_nodes_floor ON nodes(floor_id);
CREATE INDEX idx_edges_from  ON edges(from_node);
CREATE INDEX idx_edges_to    ON edges(to_node);
