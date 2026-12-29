// Schermata di guida: collega il "cervello" (guidance.js) allo schermo,
// alla simulazione e ai sensori veri.
(function () {
  "use strict";

  const { buildGraph, findPath } = window.PathOSRouting;
  const { createGuide, createHeadingFilter, normalize } = window.PathOSGuidance;
  const S = window.PathOSSensors;
  const $ = (id) => document.getElementById(id);

  // PROVVISORIO: scala e orientamento veri verranno dal piano nel database.
  const DEFAULT_PX_PER_METER = 10;

  const state = {
    floor: null, nodes: new Map(), graph: null,
    startId: null, destId: null, path: [], guide: null,
    heading: 0, compassOn: true,
    shownAngle: 0,          // angolo mostrato (continuo, per evitare giri "al contrario")
    walkTimer: null,
    stepLengthM: loadStepLength(),   // metri per passo, ricordato nel browser
    avoidStairs: false,              // opzione "Evita scale" (arriva dalla home)
    voiceOn: false, voiceUnlocked: false, lastSpoken: "", lastSpokenAt: 0,   // opzione "Guida vocale"
  };
  const headingFilter = createHeadingFilter({ tauMs: 180 });   // toglie il tremolio della bussola
  // La bussola manda decine di letture al secondo: si ridisegna al massimo una volta per fotogramma.
  const raf = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : (f) => setTimeout(f, 16);
  let renderPending = false;
  function scheduleRender() {
    if (renderPending) return;
    renderPending = true;
    raf(() => { renderPending = false; render(); });
  }

  // ── Avvio ────────────────────────────────────────────────────────────
  async function init() {
    let data;
    try {
      const res = await fetch("/api/graph");
      if (!res.ok) throw new Error("HTTP " + res.status);
      data = await res.json();
    } catch (err) { return showMessage("Impossibile caricare i dati: controlla la connessione e riprova."); }
    if (!data.floors.length) return showMessage("Nessun piano configurato.");

    state.floor = data.floors[0];
    const nodes = data.nodes.filter((n) => n.floor_id === state.floor.id);
    nodes.forEach((n) => state.nodes.set(n.id, n));
    state.graph = buildGraph(nodes, data.edges);
    // Corridoi del piano: servono al filtro a particelle (/guida?...&metodo=particelle).
    state.segments = window.PathOSParticles ? window.PathOSParticles.segmentsFromGraph(state.nodes, data.edges) : [];

    // Parametri dell'indirizzo: /guida?from=1&to=6  (li passa la home)
    const params = new URLSearchParams(location.search);
    state.destId = Number(params.get("to"));
    state.avoidStairs = params.get("avoid") === "stairs";
    state.voiceOn = params.get("voice") === "1" && "speechSynthesis" in window;
    // Metodo di posizionamento: quello originale, o il filtro a particelle (per il confronto).
    const metodo = params.get("metodo");
    state.positioning = metodo === "particelle" || metodo === "misto" ? metodo : "percorso";
    let fromId = Number(params.get("from"));
    if (!state.nodes.has(state.destId)) return showMessage("Scegli prima una destinazione dalla home.");
    if (!state.nodes.has(fromId)) {
      const entrance = nodes.find((n) => n.type === "entrance");
      fromId = entrance ? entrance.id : null;
    }
    if (fromId == null) return showMessage("Scegli un punto di partenza dalla home.");

    state.startId = fromId;
    if (!buildFrom(fromId)) {
      return showMessage(state.avoidStairs
        ? "Nessun percorso senza scale verso questa destinazione."
        : "Nessun percorso disponibile da questo punto.");
    }
    bindUI();
    bindReport();
    // Pannelli di prova (simulazione al PC, lunghezza del passo): solo con /guida?prova=1
    // Dal computer (schermo largo, mouse) non ci sono sensori: si parte direttamente in Modalità prova.
    const desktop = window.matchMedia && window.matchMedia("(min-width: 1100px) and (pointer: fine)").matches;
    const prova = params.get("prova") === "1" || desktop;
    $("desk-note").hidden = !desktop;
    $("prova-btn").hidden = desktop;   // da PC la simulazione è sempre aperta
    $("sim-panel").hidden = !prova;
    $("step-panel").hidden = !prova;
    $("prova-btn").addEventListener("click", () => {          // link "Modalità prova": apre/chiude i pannelli
      $("sim-panel").hidden = !$("sim-panel").hidden;
      $("step-panel").hidden = $("sim-panel").hidden;
    });
    // Senza bussola la freccia non funziona: all'avvio si mostra solo il pulsante per attivarla
    // (tranne in Modalità prova, dove si usa lo slider al PC).
    $("sensors-gate").hidden = prova;
    // Statistiche per l'admin: solo partenza, arrivo e ora. Le prove al PC non contano.
    if (!prova) logTrip(fromId);
    $("step-length").value = state.stepLengthM.toFixed(2);
    if (state.positioning === "particelle") window.toast("Metodo: filtro a particelle");
    if (state.positioning === "misto") window.toast("Metodo: misto (filtro come controllo)");
    if (state.voiceOn) {
      // I browser permettono di parlare solo dopo un tocco dell'utente sulla pagina.
      window.toast("Tocca lo schermo per attivare la guida vocale");
      document.addEventListener("pointerdown", () => {
        state.voiceUnlocked = true;
        state.lastSpokenAt = Date.now();
        speak("Guida vocale attiva");
      }, { once: true });
    }
    render();
    S.keepAwake().then((ok) => {
      $("awake-out").textContent = ok ? "Schermo sempre acceso: attivo" : "Schermo sempre acceso: non disponibile su questo browser";
    });
  }

  function showMessage(text) {
    $("guide-missing-text").textContent = text;
    $("guide-missing").hidden = false;
    $("guide-screen").hidden = true;
    $("sensors-gate").hidden = true;
    $("sim-panel").hidden = true;
    $("step-panel").hidden = true;
  }

  // Calcola il percorso da un nodo alla destinazione e prepara la guida.
  // startPt (facoltativo): dove stima il filtro che tu sia. Il percorso parte da lì ("Tu sei qui",
  // punto provvisorio con id -1) e va al nodo nodeId, così la guida ti fa prima tornare sul corridoio giusto.
  const HERE = -1;
  function buildFrom(nodeId, startPt) {
    const result = findPath(state.graph, nodeId, state.destId, { avoid: state.avoidStairs ? ["stairs"] : [] });
    if (!result) return false;
    state.nodes.delete(HERE);
    const ppm0 = state.floor.px_per_meter || DEFAULT_PX_PER_METER, first = state.nodes.get(result.path[0]);
    const fromHere = startPt && Math.hypot(startPt.x - first.x, startPt.y - first.y) > ppm0;
    if (fromHere) state.nodes.set(HERE, { id: HERE, x: startPt.x, y: startPt.y, name: "Tu sei qui", type: "corridor", floor_id: state.floor.id });
    state.path = fromHere ? [HERE, ...result.path] : result.path;
    state.guide = createGuide({
      path: state.path,
      nodes: state.nodes,
      pxPerMeter: state.floor.px_per_meter || DEFAULT_PX_PER_METER,
      northOffsetDeg: state.floor.north_offset_deg || 0,
      stepLengthM: state.stepLengthM,
      maxOffAngleDeg: 80,   // tolleranza della bussola per distinguere avanti / indietro / di lato
      positioning: state.positioning,
      segments: state.segments,
      startSpreadM: fromHere ? 2 : 0.3,   // si riparte da una stima, non da un QR: più incertezza
    });
    const options = result.path.map((id) => {
      const o = document.createElement("option");
      o.value = String(id);
      o.textContent = state.nodes.get(id).name;
      return o;
    });
    $("qr-sim-select").replaceChildren(...options);
    buildRoutePanel();
    return true;
  }

  // ── Pannello "Il percorso" (schermi larghi) ──────────────────────────
  // Solo quello che serve: partenza, svolte e arrivo, con la distanza dalla partenza.
  function buildRoutePanel() {
    const ppm = state.floor.px_per_meter || DEFAULT_PX_PER_METER;
    const pts = state.path.map((id) => state.nodes.get(id));
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
    const dir = (a, b) => (Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI;
    const items = [];
    pts.forEach((n, i) => {
      const m = Math.round(cum[i] / ppm);
      if (i === 0) { items.push({ i, kind: "start", title: n.name, sub: "Partenza" }); return; }
      if (i === pts.length - 1) { items.push({ i, kind: "end", title: n.name, sub: "Arrivo · " + m + " m" }); return; }
      const turn = normalize(dir(n, pts[i + 1]) - dir(pts[i - 1], n));
      if (Math.abs(turn) > 45) items.push({ i, kind: turn > 0 ? "right" : "left", title: "Gira a " + (turn > 0 ? "destra" : "sinistra"), sub: n.name + " · " + m + " m" });
    });
    const total = cum[cum.length - 1] / ppm;
    $("route-title").textContent = pts[0].name + " → " + pts[pts.length - 1].name;
    $("route-summary").textContent = Math.round(total) + " m · circa " + Math.max(1, Math.round(total / 1.2 / 60)) + " min a piedi" +
      (state.avoidStairs ? " · senza scale" : "");
    const ICONS = { start: "●", end: "⚑", right: "↱", left: "↰" };
    state.routeItems = [];
    $("route-steps").replaceChildren(...items.map((it) => {
      const li = document.createElement("li");
      li.className = "rs rs-" + it.kind;
      state.routeItems.push({ li, cum: cum[it.i] });
      const ico = document.createElement("span"); ico.className = "rs-icon"; ico.textContent = ICONS[it.kind]; ico.setAttribute("aria-hidden", "true");
      const txt = document.createElement("span"); txt.className = "rs-text";
      const b = document.createElement("b"); b.textContent = it.title;
      const sm = document.createElement("small"); sm.textContent = it.sub;
      txt.append(b, sm);
      li.append(ico, txt);
      return li;
    }));
  }

  // Evidenzia la tappa successiva; quelle già superate diventano "fatte".
  function updateRoutePanel(arrived) {
    const s = state.guide.state.s;
    let currentSet = false;
    (state.routeItems || []).forEach(({ li, cum }) => {
      const done = arrived || cum <= s + 1;
      li.classList.toggle("done", done);
      const cur = !done && !currentSet;
      li.classList.toggle("current", cur);
      if (cur) { li.setAttribute("aria-current", "step"); currentSet = true; } else li.removeAttribute("aria-current");
    });
  }

  // ── Disegno dello schermo ────────────────────────────────────────────
  function render() {
    const s = state.guide.update(state.compassOn ? state.heading : null);
    $("nav-target").textContent = state.nodes.get(state.destId).name;
    $("distance").textContent = String(Math.round(s.remainingM));
    $("nav-hint").textContent = s.hint;
    speakHint(s);
    $("nav-next").textContent = s.arrived || !s.nextName
      ? "" : "Prossimo punto: " + s.nextName + (s.distanceM == null ? "" : " · " + Math.round(s.distanceM) + " m");

    // Rotazione sempre per la via più corta (es. da 170° a -170° sono 20°, non 340°).
    state.shownAngle += normalize(s.arrowDeg - normalize(state.shownAngle));
    const arrow = $("arrow");
    arrow.style.transform = "rotate(" + state.shownAngle + "deg)";
    const onTarget = s.arrived || Math.abs(s.arrowDeg) <= 20;     // direzione giusta: tutto verde
    arrow.classList.toggle("on-target", onTarget);
    $("arrow-wrap").classList.toggle("on-target", onTarget);
    $("nav-hint").classList.toggle("on-target", onTarget);

    // Schermata d'arrivo (sparisce se si ricomincia o un QR riporta indietro).
    if (s.arrived && $("arrival").hidden) {
      const dest = state.nodes.get(state.destId);
      $("arrival-name").textContent = dest.name;
      $("arrival-desc").textContent = dest.description || "";
    }
    $("arrival").hidden = !s.arrived;
    updateRoutePanel(s.arrived);
    if (s.arrived) { stopWalk(); S.releaseAwake(); }   // arrivati: lo schermo può spegnersi
  }

  // ── Guida vocale (Web Speech API): legge le indicazioni quando cambiano ──
  function speak(text) {
    if (!state.voiceOn || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();                       // la nuova indicazione sostituisce la precedente
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "it-IT";
    window.speechSynthesis.speak(u);
  }

  // Parla solo se l'indicazione è cambiata e non più di una volta ogni 2,5 s: la bussola al chiuso
  // può far "oscillare" il suggerimento vicino alle soglie. L'arrivo si annuncia sempre subito.
  function speakHint(s) {
    if (!state.voiceOn || !state.voiceUnlocked || s.hint === state.lastSpoken) return;
    const now = Date.now();
    if (!s.arrived && now - state.lastSpokenAt < 2500) return;
    state.lastSpoken = s.hint;
    state.lastSpokenAt = now;
    speak(s.hint);
  }

  // ── Statistiche e segnalazioni (verso l'area admin) ──────────────────
  function postJson(url, body) {
    return fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
      credentials: "same-origin", body: JSON.stringify(body) });
  }

  function logTrip(fromId) {
    postJson("/api/trips", { from_node: fromId, to_node: state.destId, avoid_stairs: state.avoidStairs })
      .catch(() => { /* offline: la guida funziona lo stesso, si perde solo il conteggio */ });
  }

  // Punto del percorso più vicino alla posizione attuale: dice all'admin DOVE c'è il problema.
  function nearestPathNode() {
    const pos = state.guide.state.pos;
    let best = null, bestD = Infinity;
    for (const id of state.path) {
      if (id === HERE) continue;           // il punto provvisorio non esiste nel database
      const n = state.nodes.get(id);
      const d = Math.hypot(n.x - pos.x, n.y - pos.y);
      if (d < bestD) { bestD = d; best = n; }
    }
    return best;
  }

  function bindReport() {
    const sheet = $("report-sheet"), form = $("report-form");
    let where = null;
    $("report-btn").addEventListener("click", () => {
      where = nearestPathNode();
      $("report-where").textContent = where ? "Vicino a: " + where.name : "";
      form.reset();
      sheet.hidden = false;
    });
    $("report-cancel").addEventListener("click", () => { sheet.hidden = true; });
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const cat = form.querySelector("input[name=report-cat]:checked");
      if (!cat) { window.toast("Scegli che problema c'è", true); return; }
      $("report-send").disabled = true;
      try {
        const res = await postJson("/api/reports", {
          category: cat.value, node_id: where ? where.id : null, note: $("report-note").value.trim() || null,
        });
        if (res.status === 429) throw new Error("Troppe segnalazioni: riprova tra qualche minuto");
        if (!res.ok) throw new Error("Segnalazione non inviata");
        sheet.hidden = true;
        window.toast("Grazie! Segnalazione inviata");
      } catch (err) {
        window.toast(err instanceof TypeError ? "Connessione assente: riprova" : err.message, true);
      } finally {
        $("report-send").disabled = false;
      }
    });
  }

  // ── Riallineamento (QR vero o simulato) ──────────────────────────────
  function reanchor(nodeId) {
    if (!state.nodes.has(nodeId)) { window.toast("QR non riconosciuto", true); return; }
    if (state.guide.setPositionToNode(nodeId)) {
      window.toast("Posizione aggiornata");
    } else if (buildFrom(nodeId)) {          // sei fuori dal percorso: lo ricalcolo
      window.toast("Percorso ricalcolato");
    } else {
      window.toast("Nessun percorso da questo punto", true);
      return;
    }
    S.keepAwake();   // dopo un arrivo, se si riparte, lo schermo resta di nuovo acceso
    render();
  }

  // Un passo. Con la bussola attiva: verso il bersaglio la distanza scende, nella direzione
  // opposta risale, di lato non conta (vedi guidance.js).
  function stepOnce() {
    state.stepsDetected = (state.stepsDetected || 0) + 1;
    $("steps-out").textContent = "Passi rilevati: " + state.stepsDetected;
    state.guide.step(state.compassOn ? state.heading : null);
    // Filtro a particelle (metodo "particelle" o "misto"): se sei fuori dal percorso da qualche
    // passo, lo ricalcolo da dove stima il filtro.
    const off = state.guide.state.offRouteNode;
    if (off != null && off !== state.destId && buildFrom(off, state.guide.state.pfPos)) window.toast("Percorso ricalcolato");
    render();
  }

  // ── Lunghezza del passo: memorizzata nel browser, con limiti plausibili ──
  function loadStepLength() {
    try {
      const v = Number(localStorage.getItem("pathos.stepLengthM"));
      if (v >= 0.2 && v <= 1.5) return v;
    } catch (_) { /* storage non disponibile: si usa il valore standard */ }
    return 0.7;
  }

  function applyStepLength(m, message) {
    if (!(m >= 0.2 && m <= 1.5)) { window.toast("Valore non plausibile (tra 0,2 e 1,5 m)", true); return false; }
    state.stepLengthM = m;
    state.guide.setStepLengthM(m);
    $("step-length").value = m.toFixed(2);
    try { localStorage.setItem("pathos.stepLengthM", String(m)); } catch (_) { /* pazienza */ }
    window.toast(message);
    return true;
  }

  // ── Camminata automatica (simulazione) ───────────────────────────────
  function stopWalk() {
    if (state.walkTimer) { clearInterval(state.walkTimer); state.walkTimer = null; }
  }

  function bindUI() {
    $("heading-range").addEventListener("input", () => {
      state.heading = Number($("heading-range").value);
      $("heading-out").textContent = state.heading + "°";
      render();
    });
    $("compass-on").addEventListener("change", () => {
      state.compassOn = $("compass-on").checked;
      render();
    });
    $("step-btn").addEventListener("click", stepOnce);
    $("walk-btn").addEventListener("click", () => {
      if (state.walkTimer) return stopWalk();
      state.walkTimer = setInterval(stepOnce, 400);
    });
    $("reset-btn").addEventListener("click", () => {
      stopWalk();
      buildFrom(state.startId);
      render();
    });
    $("qr-sim-btn").addEventListener("click", () => reanchor(Number($("qr-sim-select").value)));

    $("step-length-save").addEventListener("click", () => {
      applyStepLength(Number(String($("step-length").value).replace(",", ".")), "Passo salvato");
    });

    // Sensori veri. Le due richieste di permesso partono insieme, subito nel gesto
    // dell'utente: su iOS un permesso chiesto "dopo un await" può essere rifiutato.
    $("sensors-btn").addEventListener("click", async () => {
      stopWalk();
      try {
        await Promise.all([
          S.startCompass((deg) => {
            // Filtro: la bussola al chiuso trema di qualche grado anche da ferma.
            const heading = Math.round(headingFilter.push(deg, performance.now())) % 360;
            if (state.compassOn && heading === state.heading) return;   // nulla è cambiato di visibile
            state.heading = heading;
            state.compassOn = true;
            $("compass-on").checked = true;
            $("heading-range").value = String(heading);
            $("heading-out").textContent = heading + "°";
            scheduleRender();
          }),
          S.startSteps(stepOnce),
        ]);
        $("sensors-gate").hidden = true;               // fatto: si vede la guida
        $("sensors-again").hidden = true;
        window.toast("Sensori attivi: cammina!");
      } catch (err) {
        $("gate-error").textContent = err.message + ". Riprova, oppure controlla i permessi del browser.";
        $("gate-error").hidden = false;
      }
    });
    // "Continua senza": si chiude la schermata ma resta un pulsante per attivarla più tardi.
    $("gate-skip").addEventListener("click", () => {
      $("sensors-gate").hidden = true;
      $("sensors-again").hidden = false;
    });
    $("sensors-again").addEventListener("click", () => { $("sensors-gate").hidden = false; });

    $("qr-btn").addEventListener("click", async () => {
      const box = $("qr-reader");
      if (box.dataset.on === "1") { await S.stopQr(); box.dataset.on = ""; return; }
      try {
        box.dataset.on = "1";
        await S.startQr("qr-reader", async (nodeId, kind) => {
          await S.stopQr();
          box.dataset.on = "";
          if (kind === "dest") { window.toast("Questo QR indica una destinazione: scansionalo dalla home", true); return; }
          reanchor(nodeId);
        });
      } catch (err) {
        box.dataset.on = "";
        window.toast(err.message, true);
      }
    });
  }

  init(); // lo script è in fondo alla pagina: il DOM esiste già
})();
