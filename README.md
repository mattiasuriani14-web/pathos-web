# PathOS – Navigazione indoor (versione miniatura)

Web app (PWA) che guida una persona **dentro un edificio** con una freccia, come un navigatore:
scegli dove sei e dove vuoi andare, e il telefono ti accompagna usando **bussola, contapassi e QR code**.

Progetto per l'esame di **Applicazioni Web** (UniMoRe), con i dati reali del **Piano Terra** di un dipartimento.
🌐 **Demo online:** [surio.pythonanywhere.com](https://surio.pythonanywhere.com) ·
📊 **Presentazione:** [`docs/presentazione.pdf`](docs/presentazione.pdf)

<p align="center">
  <img src="docs/home.png" width="200" alt="Home: posizione, ricerca della destinazione">
  <img src="docs/attiva-bussola.png" width="200" alt="Richiesta di attivare la bussola">
  <img src="docs/guida.png" width="200" alt="Guida: freccia verde nella direzione giusta">
  <img src="docs/arrivo.png" width="200" alt="Schermata di arrivo">
</p>

---

## 1. Il problema e l'obiettivo

Chi entra per la prima volta in un edificio universitario (matricole, visitatori, persone con
difficoltà motorie) fatica a trovare aule, uffici e servizi: i cartelli sono pochi e le piantine
statiche non dicono *dove sei tu*.

- Il **GPS non funziona al chiuso** (precisione di decine di metri, segnale debole).
- Le soluzioni indoor professionali usano **beacon Bluetooth o Wi-Fi**: hardware da installare e mantenere.

**Obiettivo di PathOS:** guidare passo passo fino a destinazione usando **solo il telefono**
(bussola e accelerometro) e qualche **QR code** stampato, senza installare app né hardware.
Il gestore dell'edificio descrive il piano come un **grafo** (punti e corridoi) da un'area admin.

## 2. Cosa fa

**Per chi si orienta (telefono)**
- **Home**: posizione attuale (predefinita: ingresso principale, oppure scelta a mano o con QR),
  ricerca della destinazione mentre scrivi, opzioni *Evita scale* e *Guida vocale*.
- **Guida**: freccia che indica dove andare, metri che mancano, avvisi come
  "All'incrocio gira a destra". La freccia diventa **verde** quando si va nella direzione giusta.
- **QR code**: `pathos:node:<id>` = "sei qui" (riallinea la posizione),
  `pathos:dest:<id>` = destinazione.
- **Arrivo**: schermata "Sei arrivato!". **PWA**: installabile, funziona anche offline dopo la prima visita.
- **Segnala un problema**: durante la guida (passaggio chiuso, porta bloccata, indicazione sbagliata),
  con il punto più vicino a dove ti trovi.

**Per chi gestisce l'edificio (area admin, con login)**
- **Panoramica**: punti attivi, collegamenti chiusi, segnalazioni da gestire, percorsi avviati negli ultimi
  7 giorni (grafico) e destinazioni più cercate.
- **Segnalazioni** con workflow *Nuova → In corso → Risolta* e un clic per disattivare il punto segnalato.
- Planimetria interattiva (Leaflet) su cui posizionare i punti con un clic.
- **CRUD** completo di punti e collegamenti, con coordinate e lunghezze in metri.
- Disattivazione temporanea di un punto o di un tratto (es. corridoio chiuso): i percorsi lo evitano.
- Scala e orientamento della planimetria rispetto al Nord.
- Utente connesso e pulsante **Esci** (logout) in fondo alla barra laterale.

<p align="center"><img src="docs/admin.png" width="760" alt="Area admin: panoramica con numeri, grafico dei percorsi e destinazioni più cercate"></p>

## 3. Architettura

```mermaid
flowchart LR
  subgraph Telefono["Browser (telefono / PC)"]
    H["Home<br/>home.js"]
    G["Guida<br/>guida.js · guidance.js<br/>routing.js (A*) · sensors.js"]
    A["Admin<br/>admin.js + Leaflet"]
    SW["Service worker<br/>(cache offline)"]
  end
  subgraph Server["Server Flask"]
    P["pages.py<br/>pagine HTML"]
    M["api_map.py<br/>GET /api/graph · /api/search"]
    F["api_feedback.py<br/>POST segnalazioni · percorsi"]
    AD["api_admin.py<br/>CRUD · segnalazioni · statistiche<br/>(login richiesto)"]
    AU["auth.py<br/>login · sessioni"]
  end
  DB[("SQLite<br/>floors · nodes · edges · users<br/>reports · trips")]
  H & G -- "JSON" --> M
  G -- "JSON" --> F
  A -- "JSON" --> AD
  A -- "JSON" --> AU
  M & F & AD & AU --> DB
```

Architettura **client-server a API**: il server Flask fornisce le pagine e un'API REST in JSON;
il database SQLite contiene piano, punti, collegamenti, utenti, segnalazioni e percorsi avviati. Il **calcolo del percorso e la guida
avvengono nel browser**: il telefono scarica il grafo una volta (`/api/graph`) e da lì lavora con i
propri sensori, anche senza rete.

## 4. Stack e motivazione delle scelte

| Scelta | Perché | Trade-off accettato |
|---|---|---|
| **Flask** (Python) | leggero, blueprint per separare pagine / API / admin, adatto a poche API ben definite | meno "pronto all'uso" di Django: login e validazione scritti a mano |
| **SQLite** | nessun server da installare, un solo file, più che sufficiente per un edificio | poche scritture contemporanee; qui scrive solo l'admin |
| **JavaScript senza framework** | nessuna fase di build, codice leggibile e spiegabile riga per riga | gestione del DOM più manuale rispetto a React |
| **A\* nel browser** | il grafo di un piano è piccolo; il server resta senza stato e la guida funziona offline | il telefono scarica tutto il grafo (pochi KB) |
| **Leaflet con `CRS.Simple`** | una planimetria non è una mappa geografica: coordinate in metri sull'immagine | niente mappe del mondo (non servono al chiuso) |
| **Sensori + QR invece di GPS/beacon** | zero hardware, funziona su qualsiasi telefono | i passi accumulano errore → riallineamento alle svolte e QR |
| **PWA invece di app nativa** | un solo codice, nessuno store, installabile | servono HTTPS e permessi (soprattutto su iPhone) |
| **SQL scritto a mano (niente ORM)** | query e vincoli visibili nello schema, query parametrizzate | conversione manuale delle righe in JSON |
| **Misure prese a passi** | rilievo veloce dell'edificio con un telefono | precisione di circa ±0,5 m, corretta con le prove sul posto |

## 5. Come funziona la guida

1. **Percorso**: A\* calcola il percorso più breve sul grafo (con *Evita scale* i nodi "scale" vengono saltati).
2. **Posizione = un numero**: i metri percorsi lungo il percorso. Il corridoio è un **flusso**:
   non serve passare esattamente sui punti.
3. **Passi**: l'accelerometro conta solo il movimento **verticale** e solo se arriva **a ritmo**
   (muovere il braccio non conta come camminare).
4. **Bussola**: decide il verso di ogni passo (avanti: i metri scendono; indietro: risalgono; di lato: ignorato).
5. **Svolte**: a 3 m da un incrocio l'app avvisa, entro 1,5 m la freccia gira. Quando la bussola vede che
   hai **girato davvero**, la posizione si riallinea all'incrocio: l'errore non passa al corridoio dopo.
6. **QR**: un QR "sei qui" riporta la posizione esattamente su quel punto.

## 6. Installazione e avvio

```bash
python -m venv .venv
.venv\Scripts\activate             # Windows  (macOS/Linux: source .venv/bin/activate)
pip install -r requirements.txt
flask --app app init-db            # crea il database
flask --app app seed               # carica i dati reali del Piano Terra
flask --app app create-admin admin # crea l'utente amministratore (chiede la password)
flask --app app run                # PC: http://127.0.0.1:5000
```

**Dal telefono** servono HTTPS (sensori e fotocamera lo richiedono). Con PC e telefono sulla stessa rete:

```bash
flask --app app run --host 0.0.0.0 --cert adhoc
```

e sul telefono si apre `https://<IP-del-PC>:5000`. Passaggi completi e soluzioni ai problemi comuni:
[`COME-AVVIARE-PATHOS.txt`](COME-AVVIARE-PATHOS.txt).

**Provare dal PC senza telefono**: aggiungere `&prova=1` all'indirizzo della guida
(es. `/guida?from=1&to=13&prova=1`) per simulare direzione e passi.

## 7. Struttura del codice

```
app.py              avvio, comandi init-db / seed / create-admin, gestione errori
config.py, db.py    configurazione e connessione SQLite
schema.sql          tabelle: floors, nodes, edges, users, reports, trips
seed.py             dati reali del Piano Terra (tratti misurati in passi + direzione)
routes/
  pages.py          pagine: home, guida, login, admin
  auth.py           login/logout, protezione dell'area admin, limite ai tentativi
  api_map.py        API pubbliche: grafo e ricerca
  api_feedback.py   API pubbliche: segnalazioni e percorsi avviati (con limite di richieste)
  api_admin.py      API admin: CRUD di punti, collegamenti, piano e segnalazioni; statistiche
templates/          home, guida, login, admin, base, errore
static/js/
  routing.js        A* (percorso più breve)
  guidance.js       guida: posizione, svolte, freccia, contapassi
  sensors.js        bussola, accelerometro, QR, schermo sempre acceso
  home.js · guida.js · admin.js · login.js   logica delle pagine
static/sw.js        service worker (PWA, cache offline)
static/vendor/      Leaflet e html5-qrcode (in locale, nessuna CDN)
tests/              test automatici
```

## 8. API

| Metodo | Percorso | Descrizione |
|---|---|---|
| GET | `/api/graph` | piano, punti e collegamenti attivi |
| GET | `/api/search?q=` | ricerca dei punti (esclusi i corridoi) |
| POST | `/api/reports` | nuova segnalazione dalla guida (max 5 ogni 10 min per IP) |
| POST | `/api/trips` | percorso avviato: solo partenza, arrivo e ora (per le statistiche) |
| POST | `/api/auth/login` · `/api/auth/logout` | accesso amministratore |
| GET · POST | `/api/admin/nodes` | elenco / nuovo punto |
| PATCH · DELETE | `/api/admin/nodes/<id>` | modifica / elimina punto |
| GET · POST | `/api/admin/edges` | elenco / nuovo collegamento |
| PATCH · DELETE | `/api/admin/edges/<id>` | modifica / elimina collegamento |
| PATCH | `/api/admin/floors/<id>` | scala e orientamento della planimetria |
| GET | `/api/admin/reports?status=` | segnalazioni (filtro: nuova, in_corso, risolta) |
| PATCH · DELETE | `/api/admin/reports/<id>` | cambia stato / elimina segnalazione |
| GET | `/api/admin/stats` | numeri della panoramica: mappa, segnalazioni, percorsi |

Le API admin rispondono `401` senza login; gli errori sono sempre in JSON.

**Sicurezza**: password con hash, query parametrizzate, campi modificabili in whitelist, login solo
JSON (CSRF di base), limite ai tentativi di login e alle segnalazioni anonime, chiave di sessione fuori dal repository, cookie
`HttpOnly`/`SameSite`, intestazioni di sicurezza, dati del database mostrati sempre come testo
(niente XSS), area admin mai salvata nella cache offline né in quella del browser (`no-store`: dopo il
logout il tasto "indietro" non la mostra).

## 9. I dati del piano

I punti sono stati **misurati sul posto in passi** (passo ≈ 0,7 m) e scritti in `seed.py` come tratti:
`("fondo", "p05", "S", 15)` = "dal Fondo corridoio all'Aula P0.5, verso Sud, 15 passi".
Le coordinate si ricavano da sole; le misure corrette dopo le prove sul posto sono segnalate nei
commenti. L'orientamento (43°) è stato misurato con la bussola guardando il fondo del corridoio.

<p align="center"><img src="docs/pianta.png" width="320" alt="Planimetria schematica con il grafo"></p>

## 10. Criticità affrontate

Problemi emersi **provando l'app nell'edificio** e come sono stati risolti:

| Problema osservato | Soluzione |
|---|---|
| Il contapassi perdeva circa metà dei passi | nuovo rilevatore: soglia più bassa ma movimento **verticale** e **a ritmo** |
| Muovere il braccio da fermi contava come camminare | conferma solo dopo 3 picchi regolari; i primi passi vengono recuperati |
| Su percorsi lunghi l'errore si accumulava: all'ascensore l'app indicava già la svolta (verso le scale) | **riallineamento alle svolte**: si "entra" nel corridoio dopo solo quando la bussola vede la svolta vera |
| La freccia "andava in crisi" alle svolte | la freccia segue subito chi gira; isteresi per evitare scatti e scritte che saltano |
| Chi non leggeva le istruzioni non attivava la bussola | schermata "Attiva la bussola" con la guida sfocata dietro |
| Sensori e fotocamera richiedono HTTPS; la rete universitaria blocca i tunnel | app pubblicata su **PythonAnywhere** in HTTPS; in locale `--cert adhoc` sulla stessa rete; Modalità prova da PC come riserva |

**Limiti noti**: bussola e passi al chiuso non sono precisi al metro (per questo riallineamento e QR);
un solo piano (la struttura dati ne prevede più); SQLite e piano gratuito di PythonAnywhere adatti a una demo, non a un edificio con molti utenti contemporanei.

## 11. Test

```bash
python -m pytest                    # server, API, sicurezza, dati reali del piano
node tests/routing.test.js          # A*
node tests/guidance.test.js         # guida, svolte, freccia, contapassi
node tests/guida.smoke.test.js      # pagina della guida
node tests/home.smoke.test.js       # pagina home
node tests/coords.test.js           # conversione coordinate
```

## 12. Progetto di partenza

PathOS è un'**idea mia**, nata prima di questo esame. Con questa idea partecipo anche al percorso per
startup del **TACC – UniMoRe**, dove il progetto è nella fase di **validazione dell'idea** (interviste con
potenziali utenti, come personale sanitario e viaggiatori). Al TACC **non è stato sviluppato codice**:
tutto il software di questo repository è stato scritto per l'esame.

Dal mio **prototipo** precedente vengono solo:

- l'idea di guidare con freccia, bussola, passi e QR;
- lo stile grafico ("Liquid Glass": colori, card, home).

**Sviluppato per questo esame**: server Flask con API REST, database SQLite, autenticazione, area admin
con CRUD e mappa Leaflet, ricerca, algoritmo A\*, motore della guida (posizione lungo il percorso,
contapassi, svolte, riallineamento), segnalazioni con workflow e dashboard statistiche, PWA offline, dati reali del piano misurati sul posto, test automatici.

## 13. Dichiarazione uso di AI

Si dichiara che per la realizzazione del presente progetto software ci si è avvalsi dell'ausilio del
seguente strumento di Intelligenza Artificiale Generativa:

- **Claude (Anthropic)**: utilizzato come assistente di sviluppo, in collaborazione con l'autore,
  per la progettazione dell'architettura, la scrittura e la revisione del codice e dei test,
  il debugging, la grafica dell'interfaccia e la stesura della documentazione.

Il progetto è stato sviluppato **insieme** allo strumento: l'autore ha ideato PathOS e il suo
funzionamento, definito requisiti e priorità, scelto tra le soluzioni proposte, rilevato le misure
dell'edificio e provato l'app sul posto, indicando i problemi da correggere (contapassi, svolte,
freccia, interfaccia). L'idea di PathOS, i dati dell'edificio e le scelte di progetto sono dell'autore.
L'autore dichiara di aver effettuato personalmente la verifica funzionale e di sicurezza del codice
generato, assumendosi la piena e personale responsabilità del progetto presentato.

## Autore

**Mattia Suriani** – matricola 198513 – Corso di Applicazioni Web, UniMoRe, a.a. 2026/2027

Librerie incluse: [Leaflet](https://leafletjs.com) (BSD-2-Clause),
[html5-qrcode](https://github.com/mebjas/html5-qrcode) (Apache-2.0).
