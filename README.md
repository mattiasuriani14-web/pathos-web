# PathOS – Navigazione indoor (versione miniatura)

Web app (PWA) che guida una persona **dentro un edificio** con una freccia, come un navigatore:
scegli dove sei e dove vuoi andare, e il telefono ti accompagna usando **bussola, contapassi e QR code**.
Funziona senza GPS e senza beacon: la mappa dell'edificio è un **grafo** di punti (porte, incroci)
collegati da tratti di corridoio misurati sul posto.

Questa è una versione ridotta di PathOS, sviluppata per l'esame di **Applicazioni Web** (UniMoRe),
con i dati reali del **Piano Terra** di un dipartimento.

<p align="center">
  <img src="docs/home.png" width="200" alt="Home: posizione, ricerca della destinazione">
  <img src="docs/attiva-bussola.png" width="200" alt="Richiesta di attivare la bussola">
  <img src="docs/guida.png" width="200" alt="Guida: freccia verde nella direzione giusta">
  <img src="docs/arrivo.png" width="200" alt="Schermata di arrivo">
</p>

---

## Cosa fa

**Per chi si orienta (telefono)**
- **Home**: posizione attuale (predefinita: ingresso principale), scelta della destinazione con
  ricerca "mentre scrivi", oppure con un QR. Opzioni *Evita scale* e *Guida vocale*.
- **Guida**: freccia che indica dove andare, metri che mancano, indicazioni come
  "All'incrocio gira a destra". La freccia diventa **verde** quando si va nella direzione giusta.
- **QR code**: `pathos:node:<id>` = "sei qui" (riallinea la posizione),
  `pathos:dest:<id>` = "portami qui" (sceglie la destinazione).
- **Arrivo**: schermata "Sei arrivato!" con il nome del posto.
- **PWA**: installabile sul telefono; home e guida restano disponibili anche offline dopo la prima visita.

**Per chi gestisce l'edificio (area admin, con login)**
- Planimetria interattiva (Leaflet) per posizionare i punti con un clic.
- Gestione (CRUD) di punti e collegamenti, con coordinate e lunghezze **in metri**.
- Disattivazione temporanea di un punto o di un tratto (es. corridoio chiuso): i percorsi lo evitano.
- Scala e orientamento della planimetria rispetto al Nord.

## Come funziona la guida

1. **Percorso** – l'algoritmo **A\*** (`static/js/routing.js`) calcola il percorso più breve sul grafo,
   lato client. Con *Evita scale* i nodi di tipo "scale" vengono saltati.
2. **Posizione = un numero** – la posizione è "quanti metri ho percorso lungo il percorso".
   Il corridoio è un **flusso**: non serve passare esattamente sui punti.
3. **Passi** – l'accelerometro conta i passi guardando solo il movimento **verticale** e solo se
   arrivano **a ritmo** (così muovere il braccio non conta come camminare).
4. **Bussola** – decide il verso di ogni passo: verso la destinazione i metri scendono,
   tornando indietro risalgono, di lato il passo è ignorato.
5. **Svolte** – a 3 m da un incrocio l'app avvisa; entro 1,5 m la freccia gira. Quando la bussola
   vede che hai **girato davvero**, la posizione si riallinea all'incrocio: l'errore dei passi
   non si accumula da un corridoio all'altro.
6. **QR** – scansionare un QR "sei qui" riporta la posizione esattamente su quel punto.

## Tecnologie

| Parte | Scelta |
|---|---|
| Server | Python 3 + **Flask** (blueprint), sessioni, password con hash (werkzeug) |
| Database | **SQLite** (`schema.sql`): piani, punti, collegamenti, utenti |
| Client | HTML, CSS e **JavaScript senza framework** |
| Mappa admin | **Leaflet** (`L.CRS.Simple` + planimetria SVG) |
| QR | **html5-qrcode** |
| Sensori | DeviceOrientation (bussola), DeviceMotion (passi), Wake Lock, Web Speech (voce) |
| Test | **pytest** (server e API) + test in **Node.js** (algoritmi e pagine) |

Le librerie esterne sono incluse in `static/vendor/` (nessuna CDN): l'app funziona anche senza internet.

## Struttura

```
app.py              avvio dell'app, comandi init-db / seed / create-admin, gestione errori
config.py, db.py    configurazione e connessione SQLite
schema.sql          tabelle del database
seed.py             dati reali del Piano Terra (misure in passi + direzione)
routes/
  pages.py          pagine: home, guida, login, admin
  auth.py           login/logout, protezione delle pagine admin, limite ai tentativi
  api_map.py        API pubbliche: grafo e ricerca
  api_admin.py      API admin: CRUD di punti, collegamenti e piano
templates/          home, guida, login, admin, base, errore
static/js/
  routing.js        A* (percorso più breve)
  guidance.js       guida: posizione, passi, svolte, freccia, contapassi
  sensors.js        bussola, accelerometro, QR, schermo sempre acceso
  home.js, guida.js, admin.js, login.js   logica delle pagine
static/sw.js        service worker (PWA, cache offline)
tests/              test automatici
```

## Avvio rapido

```bash
python -m venv .venv
.venv\Scripts\activate            # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
flask --app app init-db
flask --app app seed
flask --app app create-admin admin
flask --app app run                # PC: http://127.0.0.1:5000
```

Per usarlo **dal telefono** servono HTTPS (bussola, sensori e fotocamera lo richiedono):
con PC e telefono sulla stessa rete,

```bash
flask --app app run --host 0.0.0.0 --cert adhoc
```

e sul telefono si apre `https://<IP-del-PC>:5000`. Tutti i passaggi, con le soluzioni ai problemi
più comuni, sono in [`COME-AVVIARE-PATHOS.txt`](COME-AVVIARE-PATHOS.txt).

**Provare dal PC senza telefono**: aggiungere `&prova=1` all'indirizzo della guida
(es. `/guida?from=1&to=13&prova=1`) per simulare direzione e passi.

## API

| Metodo | Percorso | Descrizione |
|---|---|---|
| GET | `/api/graph` | piano, punti e collegamenti attivi (per l'A\*) |
| GET | `/api/search?q=` | ricerca dei punti (esclusi i corridoi) |
| POST | `/api/auth/login` · `/api/auth/logout` | accesso amministratore (JSON) |
| GET · POST | `/api/admin/nodes` | elenco / nuovo punto |
| PATCH · DELETE | `/api/admin/nodes/<id>` | modifica / elimina punto |
| GET · POST | `/api/admin/edges` | elenco / nuovo collegamento |
| PATCH · DELETE | `/api/admin/edges/<id>` | modifica / elimina collegamento |
| PATCH | `/api/admin/floors/<id>` | scala e orientamento della planimetria |

Le API admin rispondono `401` senza login; gli errori sono sempre in JSON.

## Sicurezza

Password con hash, query SQL parametrizzate, campi modificabili in whitelist, login solo via JSON
(protezione CSRF di base), limite ai tentativi di login, chiave di sessione non nel repository,
cookie `HttpOnly`/`SameSite`, intestazioni di sicurezza, dati del database inseriti nella pagina
sempre come testo (niente XSS), area admin e relative API mai salvate nella cache offline.

## I dati del piano

I punti sono stati **misurati sul posto in passi** (passo ≈ 0,7 m) e scritti in `seed.py` come
tratti: `("fondo", "p05", "S", 15)` = "dal Fondo corridoio all'Aula P0.5, verso Sud, 15 passi".
Le coordinate si ricavano da sole; alcune misure sono state corrette dopo le prove sul posto
(è indicato nei commenti). L'orientamento (43°) è misurato con la bussola guardando il fondo del
corridoio. La planimetria `static/img/piano0.svg` è disegnata a partire dalle stesse misure.

<p align="center"><img src="docs/pianta.png" width="320" alt="Planimetria schematica con il grafo"></p>

## Test

```bash
python -m pytest                    # server, API, sicurezza, dati reali
node tests/routing.test.js          # A*
node tests/guidance.test.js         # guida, svolte, contapassi
node tests/guida.smoke.test.js      # pagina della guida
node tests/home.smoke.test.js       # pagina home
node tests/coords.test.js           # conversione coordinate
```

## Limiti noti

- Bussola e contapassi al chiuso non sono precisi al metro: per questo ci sono il riallineamento
  alle svolte e i QR.
- Un solo piano (la struttura dati prevede più piani).
- Sul telefono serve HTTPS; in rete locale si usa un certificato di sviluppo.
- Server di sviluppo Flask: adatto alla demo, non a un uso in produzione.

## Prototipo di partenza

PathOS nasce come progetto più ampio (startup incubata al TACC – UniMoRe), che ha autorizzato
la pubblicazione di questa versione. Dal **prototipo** precedente vengono:

- lo stile grafico ("Liquid Glass": colori, card, home);
- l'idea di guidare con freccia, bussola, passi e QR.

Sono stati **sviluppati per questo esame**: il server Flask, il database, l'autenticazione, l'area
admin con CRUD e mappa, la ricerca, l'algoritmo A\*, il motore della guida (posizione lungo il
percorso, contapassi, svolte, riallineamento), la PWA, i dati reali del piano e i test.

## Uso dell'intelligenza artificiale

Durante lo sviluppo è stato usato **Claude (Anthropic)** come assistente per: progettare
l'architettura, scrivere e rivedere parte del codice e dei test, cercare errori, preparare grafica e
documentazione.

L'autore ha definito i requisiti e il funzionamento dell'app, preso le misure dell'edificio,
provato l'app sul posto e segnalato i problemi da correggere, scelto tra le soluzioni proposte e
verificato il risultato. Ogni parte del codice è stata letta, provata e compresa dall'autore.

## Autore

**<Mattia Suriani>** – matricola <198513 – Corso di Applicazioni Web, UniMoRe, a.a. 2026/2027

Librerie incluse: [Leaflet](https://leafletjs.com) (BSD-2-Clause),
[html5-qrcode](https://github.com/mebjas/html5-qrcode) (Apache-2.0).
