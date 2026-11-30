// Home: posizione (QR), opzioni, ricerca della destinazione e avvio della guida.
(function () {
  "use strict";

  const S = window.PathOSSensors;
  const $ = (id) => document.getElementById(id);
  const TYPE_LABELS = { room: "Aula", office: "Ufficio", service: "Servizi", stairs: "Scale", elevator: "Ascensore", entrance: "Ingresso" };
  const voiceSupported = "speechSynthesis" in window;

  // Preferenze ricordate nel browser (lo storage può non essere disponibile).
  const store = {
    get(key, fallback) {
      try { const v = localStorage.getItem("pathos." + key); return v === null ? fallback : v; }
      catch (_) { return fallback; }
    },
    set(key, value) { try { localStorage.setItem("pathos." + key, String(value)); } catch (_) { /* pazienza */ } },
  };

  const state = {
    nodes: new Map(),        // id -> nodo
    positionId: null,        // dove sei
    dest: null,              // {id, name}: dove vai
    avoidStairs: store.get("avoidStairs", "0") === "1",
    voice: store.get("voice", "0") === "1" && voiceSupported,
  };

  // ── Avvio ────────────────────────────────────────────────────────────
  async function init() {
    bindToggles();
    bindSearch();
    bindPositionPicker();
    bindScanner();
    $("start-btn").addEventListener("click", startNavigation);
    renderToggles();
    updateStart();

    try {
      const res = await fetch("/api/graph");
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      data.nodes.forEach((n) => state.nodes.set(n.id, n));
    } catch (_) { window.toast("Impossibile caricare i punti: controlla la connessione", true); }

    // Posizione di partenza: l'ultima scansionata, altrimenti l'ingresso.
    const saved = Number(store.get("position", ""));
    const entrance = [...state.nodes.values()].find((n) => n.type === "entrance");
    state.positionId = state.nodes.has(saved) ? saved : entrance ? entrance.id : null;
    renderPosition();
    updateStart();
  }

  function renderPosition() {
    const n = state.nodes.get(state.positionId);
    $("pos-name").textContent = n ? n.name : "Non impostata";
  }

  // ── Opzioni: Evita scale e Guida vocale ──────────────────────────────
  function renderToggles() {
    for (const [id, on] of [["avoid-btn", state.avoidStairs], ["voice-btn", state.voice]]) {
      $(id).classList.toggle("active", on);
      $(id).setAttribute("aria-pressed", String(on));
    }
    if (!voiceSupported) { $("voice-btn").disabled = true; $("voice-btn").title = "Non supportata da questo browser"; }
  }

  function bindToggles() {
    $("avoid-btn").addEventListener("click", () => {
      state.avoidStairs = !state.avoidStairs;
      store.set("avoidStairs", state.avoidStairs ? 1 : 0);
      renderToggles();
    });
    $("voice-btn").addEventListener("click", () => {
      state.voice = !state.voice;
      store.set("voice", state.voice ? 1 : 0);
      renderToggles();
      if (state.voice) {                       // conferma a voce (e il tocco "sblocca" la sintesi vocale)
        const u = new SpeechSynthesisUtterance("Guida vocale attiva");
        u.lang = "it-IT";
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(u);
      }
    });
  }

  // ── Ricerca della destinazione ───────────────────────────────────────
  // Due ricerche con lo stesso comportamento: destinazione e (a mano) posizione.
  // makeSearch collega un campo di testo al suo elenco di suggerimenti.
  function makeSearch(inputId, listId, onPick, onType) {
    const input = $(inputId), list = $(listId);
    let timer = null;
    let lastRequest = 0;   // scarta le risposte arrivate in ritardo

    async function run(q) {
      const mine = ++lastRequest;
      try {
        const res = await fetch("/api/search?q=" + encodeURIComponent(q));
        if (!res.ok) throw new Error("HTTP " + res.status);
        const data = await res.json();
        if (mine === lastRequest) show(data.results);
      } catch (_) {
        if (mine === lastRequest) info("Connessione assente: riprova");
      }
    }
    function show(results) {
      if (!results.length) { info("Nessun risultato"); return; }
      list.replaceChildren(...results.map((r) => {
        const li = document.createElement("li");
        li.className = "suggestion-item";
        const name = document.createElement("span");
        name.textContent = r.name;                       // textContent: i dati del DB non diventano mai HTML
        const tag = document.createElement("span");
        tag.className = "floor-tag";
        tag.textContent = TYPE_LABELS[r.type] || r.type;
        li.append(name, tag);
        li.addEventListener("click", () => { hide(); onPick(r); });
        return li;
      }));
      list.hidden = false;
    }
    function info(text) {   // riga informativa (non cliccabile) al posto dei suggerimenti
      const li = document.createElement("li");
      li.className = "suggestion-info";
      li.textContent = text;
      list.replaceChildren(li);
      list.hidden = false;
    }
    function hide() { list.hidden = true; }

    input.addEventListener("input", () => {
      if (onType) onType();
      clearTimeout(timer);
      timer = setTimeout(() => run(input.value.trim()), 200);
    });
    input.addEventListener("focus", () => run(input.value.trim()));   // a campo vuoto: elenco completo
    document.addEventListener("click", (e) => {
      if (!input.closest(".search-container").contains(e.target)) hide();
    });
    return { hide };
  }

  function bindSearch() {
    makeSearch("search-input", "suggestions", selectDest, () => { state.dest = null; updateStart(); });
  }

  // ── Posizione scelta a mano ──────────────────────────────────────────
  function bindPositionPicker() {
    const search = makeSearch("pos-input", "pos-suggestions", (node) => {
      setPosition(node.id);
      window.toast("Posizione: " + node.name);
      closePicker();
    });
    function closePicker() {
      search.hide();
      $("pos-search").hidden = true;
      $("pos-box").hidden = false;
    }
    $("pos-change-btn").addEventListener("click", () => {
      $("pos-box").hidden = true;
      $("pos-search").hidden = false;
      $("pos-input").value = "";
      $("pos-input").focus();
    });
    $("pos-cancel").addEventListener("click", closePicker);
  }

  function setPosition(id) {
    state.positionId = id;
    store.set("position", id);
    renderPosition();
    updateStart();
  }

  function selectDest(node) {
    state.dest = { id: node.id, name: node.name };
    $("search-input").value = node.name;
    updateStart();
  }

  // ── Avvio della guida ────────────────────────────────────────────────
  function updateStart() {
    const btn = $("start-btn");
    const ready = !!state.dest && state.positionId != null;
    btn.disabled = !ready;
    btn.classList.toggle("ready", ready);
    btn.textContent = state.dest ? "Avvia navigazione verso " + state.dest.name : "Avvia navigazione";
  }

  function startNavigation() {
    if (!state.dest || state.positionId == null) return;
    const params = new URLSearchParams({ from: state.positionId, to: state.dest.id });
    if (state.avoidStairs) params.set("avoid", "stairs");
    if (state.voice) params.set("voice", "1");
    location.href = $("start-btn").dataset.guideUrl + "?" + params.toString();
  }

  // ── Scanner QR: "pathos:node:<id>" = dove sei, "pathos:dest:<id>" = dove vai ──
  function bindScanner() {
    $("scan-btn").addEventListener("click", openScanner);
    $("pos-scan-btn").addEventListener("click", openScanner);
    $("close-scanner").addEventListener("click", closeScanner);
  }

  async function openScanner() {
    $("scanner-modal").hidden = false;
    try {
      await S.startQr("qr-reader", onQr);
    } catch (err) {
      await closeScanner();
      window.toast(err.message, true);
    }
  }

  async function closeScanner() {
    await S.stopQr();
    $("scanner-modal").hidden = true;
  }

  let lastBadQr = 0;
  async function onQr(nodeId, kind) {
    const node = state.nodes.get(nodeId);
    if (!node) {                                        // lo scanner richiama più volte: un solo avviso ogni 2 s
      if (Date.now() - lastBadQr > 2000) { lastBadQr = Date.now(); window.toast("QR non riconosciuto", true); }
      return;
    }
    await closeScanner();
    if (kind === "dest") {
      selectDest(node);
      window.toast("Destinazione: " + node.name);
    } else {
      setPosition(node.id);
      window.toast("Posizione aggiornata: " + node.name);
    }
  }

  init();   // lo script è in fondo alla pagina: il DOM esiste già
})();
