# PathOS - versione miniatura (esame Applicazioni Web)

Navigazione indoor di un dipartimento: mappa Leaflet con percorsi, ricerca aule/rubrica,
area admin con CRUD. Stack: Flask + SQLite + HTML/CSS/Vanilla JS.

## Avvio
```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
flask --app app init-db
flask --app app seed                 # dati di esempio (da sostituire con quelli reali)
flask --app app create-admin admin   # chiede la password
flask --app app run --debug
```
Test: `pytest` (backend) · `node tests/routing.test.js` · `node tests/coords.test.js`

## Le 4 viste
| URL | Vista |
|---|---|
| `/` | Mappa pubblica: percorso tra due punti, sensori (bussola, passi, QR) |
| `/search` | Ricerca aule / rubrica, ogni risultato apre il percorso |
| `/login` | Login amministratore |
| `/admin` | Dashboard CRUD di nodi e archi (protetta) |

## API
Pubbliche: `GET /api/graph` · `GET /api/search?q=` · `GET /api/nodes/<id>`
Auth: `POST /api/auth/login` · `POST /api/auth/logout`
Admin (login richiesto, altrimenti 401): `GET|POST /api/admin/nodes`, `PATCH|DELETE /api/admin/nodes/<id>`,
`GET|POST /api/admin/edges`, `PATCH|DELETE /api/admin/edges/<id>`

## Struttura
```
app.py, config.py, db.py, schema.sql, seed.py
routes/   pages.py  auth.py  api_map.py  api_admin.py
templates/  base, map, search, login, admin
static/js/  coords  routing  map  search  login  admin  sensors  sensors-ui  ui  pwa
static/     sw.js  manifest.json  css/  img/
```

## Scelte tecniche (utile per l'orale)
- **Coordinate:** pixel sulla planimetria, origine in alto a sinistra. Una sola funzione
  (`static/js/coords.js`) converte per Leaflet: `[altezza - y, x]`.
- **Leaflet con `L.CRS.Simple` + `imageOverlay`:** una planimetria non è una mappa geografica,
  quindi non si usano i tile OpenStreetMap.
- **A\* lato client** su `/api/graph`; l'euristica è scalata sul rapporto peso/distanza minimo
  per restare ammissibile anche con pesi personalizzati.
- **Sicurezza:** password con hash, query parametrizzate, whitelist dei campi aggiornabili,
  tutte le route admin protette a livello di blueprint, login solo JSON (CSRF di base),
  `textContent` al posto di `innerHTML` per i dati del DB (XSS), redirect post-login solo interni.
- **PWA:** manifest + service worker (network-first, mai in cache login/admin/API admin).
- **Sensori:** bussola, contapassi, scanner QR (`pathos:node:<id>`). Richiedono HTTPS.

## Riuso vs nuovo (da completare)
- Riusato dal prototipo: design "Liquid Glass", idea di bussola/contapassi/QR, A*.
- Sviluppato per l'esame: backend Flask, DB SQLite, autenticazione, CRUD, Leaflet, ricerca, PWA, test.
