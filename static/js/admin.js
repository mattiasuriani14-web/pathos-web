// Area amministrazione: una sezione per volta (Panoramica, Segnalazioni, Punti e mappa,
// Collegamenti, Planimetria), scelta dal menu laterale. L'indirizzo (#punti, ...) dice quale.
(function () {
  "use strict";

  const { toLatLng, fromLatLng } = window.PathOSCoords;
  const $ = (id) => document.getElementById(id);

  const TYPE_LABELS = {
    room: "Aula", office: "Ufficio", service: "Servizi", corridor: "Corridoio",
    stairs: "Scale", elevator: "Ascensore", entrance: "Ingresso",
  };
  const REPORT_LABELS = { chiuso: "Passaggio chiuso", bloccato: "Porta bloccata", indicazione: "Indicazione sbagliata", altro: "Altro" };
  const STATUS_LABELS = { nuova: "Nuova", in_corso: "In corso", risolta: "Risolta" };
  const REPORT_FILTERS = [["open", "Da gestire"], ["nuova", "Nuove"], ["in_corso", "In corso"], ["risolta", "Risolte"], ["all", "Tutte"]];
  const VIEWS = {
    panoramica: ["Panoramica", "Stato della mappa, segnalazioni e uso della guida."],
    segnalazioni: ["Segnalazioni", "Problemi segnalati dagli utenti durante la guida. Se un passaggio è chiuso, disattiva il punto: i percorsi lo evitano."],
    punti: ["Punti e mappa", "Aule, servizi, incroci e ingressi. Clicca sulla mappa per posizionare un punto."],
    collegamenti: ["Collegamenti", "I tratti percorribili tra due punti. Un collegamento chiuso viene escluso dai percorsi."],
    planimetria: ["Planimetria", "Scala e orientamento: servono alla guida per trasformare passi e bussola in metri sulla mappa."],
  };

  const state = {
    floors: [], nodes: [], edges: [], reports: [], stats: null,
    view: null, reportFilter: "open", selectedId: null,
    map: null, layer: null, picker: null,
  };

  // ── Helper DOM sicuro: i figli stringa diventano nodi di testo (mai HTML) ──
  function el(tag, props, ...children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
      else node[k] = v;
    }
    node.append(...children.filter((c) => c != null));
    return node;
  }

  function switchEl(checked, label, onChange) {
    const input = el("input", { type: "checkbox", checked, ariaLabel: label });
    input.addEventListener("change", () => onChange(input.checked));
    return el("span", { className: "switch" }, input, el("span"));
  }

  // ── Chiamate API: gestisce 401 (sessione scaduta) ed errori di validazione ──
  async function api(method, url, body) {
    const opts = { method, headers: {}, credentials: "same-origin" };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(url, opts);
    if (res.status === 401) {
      location.href = "/login?next=/admin";
      throw new Error("Sessione scaduta");
    }
    if (res.status === 204) return null;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const detail = data.fields
        ? " (" + Object.entries(data.fields).map(([k, v]) => k + ": " + v).join(", ") + ")"
        : "";
      throw new Error((data.error || "Errore " + res.status) + detail);
    }
    return data;
  }

  async function run(action, okMessage) {
    try {
      await action();
      if (okMessage) window.toast(okMessage);
      await loadAll();
    } catch (err) {
      window.toast(err.message, true);
    }
  }

  async function loadAll() {
    const [graph, nodes, edges, reports, stats] = await Promise.all([
      api("GET", "/api/graph"),
      api("GET", "/api/admin/nodes"),
      api("GET", "/api/admin/edges"),
      api("GET", "/api/admin/reports"),
      api("GET", "/api/admin/stats"),
    ]);
    state.floors = graph.floors;
    state.nodes = nodes;
    state.edges = edges;
    state.reports = reports;
    state.stats = stats;
    renderAll();
  }

  function renderAll() {
    const floor = state.floors[0];
    $("floor-name").textContent = floor ? floor.name : "";
    renderOverview();
    renderReports();
    renderSelects();
    renderNodeList();
    renderEdges();
    renderFloorSettings();
    drawMap();
  }

  // ── Sezioni (menu laterale) ──────────────────────────────────────────
  function showView(name) {
    if (!VIEWS[name]) name = "panoramica";
    state.view = name;
    document.querySelectorAll(".adm-view").forEach((v) => { v.hidden = v.dataset.view !== name; });
    document.querySelectorAll(".adm-nav a").forEach((a) => {
      const on = a.dataset.view === name;
      a.classList.toggle("active", on);
      if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
    });
    $("view-title").textContent = VIEWS[name][0];
    $("view-desc").textContent = VIEWS[name][1];
    document.title = "PathOS - " + VIEWS[name][0];
    if (name === "punti") {
      // Leaflet misura il contenitore: va creato (o ridimensionato) quando la sezione è visibile.
      initMap();
      drawMap();
      if (state.map) state.map.invalidateSize();
    }
    window.scrollTo(0, 0);
  }
  window.addEventListener("hashchange", () => showView(location.hash.slice(1)));

  // ── Date ─────────────────────────────────────────────────────────────
  function dayLabel(iso) {                          // "2026-12-02" -> "mer 2"
    const d = new Date(iso + "T12:00:00Z");
    return d.toLocaleDateString("it-IT", { weekday: "short", day: "numeric", timeZone: "UTC" });
  }
  function whenLabel(utc) {                         // "2026-12-02 15:04:00" (UTC) -> ora locale
    const d = new Date(utc.replace(" ", "T") + "Z");
    return isNaN(d) ? utc : d.toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }
  const plural = (n, one, many) => n + " " + (n === 1 ? one : many);

  // ── Panoramica ───────────────────────────────────────────────────────
  function renderOverview() {
    const st = state.stats;
    if (!st) return;
    $("kpi-nodes").textContent = String(st.nodes - st.nodes_off);
    $("kpi-nodes-sub").textContent = "su " + st.nodes + (st.nodes_off ? " · " + st.nodes_off + " disattivati" : "");
    $("kpi-edges").textContent = String(st.edges_off);
    $("kpi-edges-sub").textContent = "su " + st.edges + " collegamenti";
    $("kpi-reports").textContent = String(st.reports_open);
    $("kpi-reports-sub").textContent = st.reports_new ? plural(st.reports_new, "nuova", "nuove") : "nessuna nuova";
    $("kpi-reports-box").classList.toggle("has-alert", st.reports_new > 0);
    $("kpi-trips").textContent = String(st.trips_7d);
    $("kpi-trips-sub").textContent = st.trips_total + " in totale";
    $("nav-badge").textContent = String(st.reports_new);
    $("nav-badge").hidden = !st.reports_new;

    // Grafico a barre: ogni giorno è alto in proporzione al giorno con più percorsi.
    const days = st.trips_by_day;
    const max = Math.max(1, ...days.map((d) => d.trips));
    $("trips-chart").setAttribute("aria-label", "Percorsi avviati negli ultimi 7 giorni: " +
      days.map((d) => dayLabel(d.day) + " " + d.trips).join(", "));
    $("trips-chart").replaceChildren(...days.map((d, i) => {
      const today = i === days.length - 1;
      const fill = el("div", { className: "bar-fill" });
      fill.style.height = Math.round((d.trips / max) * 100) + "%";
      return el("div", { className: "bar" + (today ? " today" : "") },
        el("span", { className: "bar-num" }, String(d.trips)), fill,
        el("span", { className: "bar-day" }, today ? "Oggi" : dayLabel(d.day)));
    }));

    // Classifica con barra proporzionale alla prima.
    const top = st.top_destinations;
    const best = top.length ? top[0].trips : 1;
    $("top-dest").replaceChildren(...top.map((t) => {
      const bar = el("i");
      bar.style.width = Math.round((t.trips / best) * 100) + "%";
      return el("li", {},
        el("span", { className: "top-name" }, t.name),
        el("span", { className: "top-count" }, plural(t.trips, "percorso", "percorsi")),
        el("span", { className: "top-bar" }, bar));
    }));
    if (!top.length) $("top-dest").replaceChildren(el("li", { className: "empty" }, "Ancora nessun percorso."));

    // Ultime 4 segnalazioni ancora da gestire.
    const open = state.reports.filter((r) => r.status !== "risolta").slice(0, 4);
    $("recent-reports").replaceChildren(...open.map((r) => el("li", {},
      el("span", { className: "when" }, whenLabel(r.created_at)),
      el("span", { className: "what" }, el("b", {}, REPORT_LABELS[r.category] || r.category),
        el("span", {}, r.node_name ? " · " + r.node_name : "")),
      el("span", { className: "status status-" + r.status }, STATUS_LABELS[r.status]))));
    if (!open.length) $("recent-reports").replaceChildren(el("li", { className: "empty" }, "Nessuna segnalazione da gestire."));
  }

  // ── Segnalazioni ─────────────────────────────────────────────────────
  const matchesFilter = (r, f) => f === "all" || (f === "open" ? r.status !== "risolta" : r.status === f);

  function renderReports() {
    $("report-chips").replaceChildren(...REPORT_FILTERS.map(([key, label]) => {
      const n = state.reports.filter((r) => matchesFilter(r, key)).length;
      return el("button", { type: "button", className: "chip", ariaPressed: String(state.reportFilter === key),
        onclick: () => { state.reportFilter = key; renderReports(); } }, label, el("b", {}, String(n)));
    }));

    const rows = state.reports.filter((r) => matchesFilter(r, state.reportFilter));
    $("reports-empty").hidden = rows.length > 0;
    $("reports-body").replaceChildren(...rows.map((r) => {
      const status = el("select", { className: "status-select status status-" + r.status,
        ariaLabel: "Stato della segnalazione " + r.id });
      for (const [value, label] of Object.entries(STATUS_LABELS)) {
        status.append(el("option", { value, textContent: label, selected: value === r.status }));
      }
      status.addEventListener("change", () =>
        run(() => api("PATCH", "/api/admin/reports/" + r.id, { status: status.value }), "Stato aggiornato"));

      const actions = el("div", { className: "row-actions" });
      if (r.node_id != null) {
        const off = !r.node_enabled;   // un clic per chiudere (o riaprire) il punto segnalato
        actions.append(el("button", { type: "button", className: "btn btn-sm" + (off ? "" : " btn-danger"),
          textContent: off ? "Riattiva punto" : "Disattiva punto",
          onclick: () => run(() => api("PATCH", "/api/admin/nodes/" + r.node_id, { enabled: off }),
            off ? "Punto riattivato" : "Punto disattivato: i percorsi lo evitano") }));
        actions.append(el("button", { type: "button", className: "btn btn-sm", textContent: "Sulla mappa",
          onclick: () => { location.hash = "punti"; openNode(state.nodes.find((n) => n.id === r.node_id)); } }));
      }
      actions.append(el("button", { type: "button", className: "btn btn-sm", textContent: "Elimina",
        onclick: () => { if (confirm("Eliminare la segnalazione?")) run(() => api("DELETE", "/api/admin/reports/" + r.id), "Segnalazione eliminata"); } }));

      return el("tr", { className: r.status === "risolta" ? "muted-row" : "" },
        el("td", { className: "when" }, whenLabel(r.created_at)),
        el("td", {}, el("b", {}, REPORT_LABELS[r.category] || r.category)),
        el("td", {}, r.node_name ? r.node_name + (r.node_enabled ? "" : " (disattivato)") : "–"),
        el("td", { className: "note" }, r.note || ""),
        el("td", {}, status),
        el("td", { className: "right" }, actions));
    }));
  }

  // ── Metri <-> pixel ──────────────────────────────────────────────────
  // Nel database le coordinate sono in pixel della planimetria; l'admin ragiona in METRI.
  const scale = () => (state.floors[0] ? state.floors[0].px_per_meter : 1);
  const toM = (px) => Math.round((px / scale()) * 10) / 10;      // 1 decimale (10 cm)
  const toPx = (m) => m * scale();

  function fillSelect(sel, items, keepValue) {
    const prev = keepValue ? sel.value : "";
    sel.replaceChildren(...items.map(([value, label]) => el("option", { value: String(value), textContent: label })));
    if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
  }

  function renderSelects() {
    fillSelect($("node-type"), Object.entries(TYPE_LABELS), true);
    fillSelect($("node-type-filter"), [["", "Tutti i tipi"], ...Object.entries(TYPE_LABELS)], true);
    fillSelect($("node-floor"), state.floors.map((f) => [f.id, f.name]), true);
    const byName = [...state.nodes].sort((a, b) => a.name.localeCompare(b.name, "it"));
    const opts = byName.map((n) => [n.id, n.name]);
    fillSelect($("edge-from"), opts, true);
    fillSelect($("edge-to"), opts, true);
    // All'inizio "Da" e "A" non devono essere lo stesso punto.
    if ($("edge-to").value === $("edge-from").value && opts.length > 1) $("edge-to").value = String(opts[1][0]);
  }

  // ── Punti: elenco ────────────────────────────────────────────────────
  function renderNodeList() {
    const q = $("node-search").value.trim().toLowerCase();
    const type = $("node-type-filter").value;
    const list = [...state.nodes]
      .filter((n) => (!q || n.name.toLowerCase().includes(q)) && (!type || n.type === type))
      .sort((a, b) => a.name.localeCompare(b.name, "it"));
    $("node-count").textContent = String(state.nodes.length);
    $("node-list").replaceChildren(...list.map((n) => el("li",
      { className: (n.enabled ? "" : "off") + (n.id === state.selectedId ? " selected" : "") },
      el("button", { type: "button", onclick: () => openNode(n) },
        el("i", { className: "dot " + (n.enabled ? "dot-on" : "dot-off") }),
        el("span", { className: "n-name" }, n.name),
        el("span", { className: "type-tag" }, TYPE_LABELS[n.type] || n.type)))));
    if (!list.length) $("node-list").replaceChildren(el("li", { className: "empty" }, "Nessun punto trovato."));
  }
  $("node-search").addEventListener("input", renderNodeList);
  $("node-type-filter").addEventListener("change", renderNodeList);

  // ── Punti: scheda (nuovo / modifica) ─────────────────────────────────
  function showForm(on) {
    $("node-form").hidden = !on;
    $("node-list-panel").hidden = on;
  }

  function openNode(n) {
    if (!n) return;
    state.selectedId = n.id;
    $("node-id").value = n.id;
    $("node-name").value = n.name;
    $("node-type").value = n.type;
    $("node-floor").value = String(n.floor_id);
    $("node-x").value = toM(n.x);
    $("node-y").value = toM(n.y);
    $("node-contact").value = n.contact || "";
    $("node-desc").value = n.description || "";
    $("node-enabled").checked = !!n.enabled;
    $("node-form-title").textContent = n.name;
    $("node-save").textContent = "Salva modifiche";
    $("node-delete").hidden = false;
    showForm(true);
    showPicker();
    drawMap();
    if (state.map) state.map.panTo(toLatLng(n.x, n.y, state.floors[0].height));
  }

  function newNode(xm, ym) {
    state.selectedId = null;
    $("node-form").reset();
    $("node-id").value = "";
    $("node-enabled").checked = true;
    if (xm != null) { $("node-x").value = xm; $("node-y").value = ym; }
    $("node-form-title").textContent = "Nuovo punto";
    $("node-save").textContent = "Aggiungi punto";
    $("node-delete").hidden = true;
    showForm(true);
    showPicker();
    drawMap();
    $("node-name").focus();
  }

  function closeNode() {
    state.selectedId = null;
    showForm(false);
    if (state.picker) { state.picker.remove(); state.picker = null; }
    renderNodeList();
    drawMap();
  }

  $("node-new").addEventListener("click", () => newNode());
  $("node-back").addEventListener("click", closeNode);
  ["node-x", "node-y"].forEach((id) => $(id).addEventListener("change", showPicker));

  $("node-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if ($("node-x").value === "" || $("node-y").value === "") {
      window.toast("Clicca sulla mappa o inserisci X e Y", true);
      return;
    }
    const payload = {
      floor_id: Number($("node-floor").value),
      name: $("node-name").value,
      type: $("node-type").value,
      x: toPx(Number($("node-x").value)),
      y: toPx(Number($("node-y").value)),
      contact: $("node-contact").value.trim() || null,
      description: $("node-desc").value.trim() || null,
      enabled: $("node-enabled").checked,
    };
    const id = $("node-id").value;
    run(async () => {
      if (id) await api("PATCH", "/api/admin/nodes/" + id, payload);
      else await api("POST", "/api/admin/nodes", payload);
      closeNode();
    }, id ? "Punto aggiornato" : "Punto aggiunto");
  });

  $("node-delete").addEventListener("click", () => {
    const id = $("node-id").value;
    if (!id || !confirm('Eliminare "' + $("node-name").value + '"? Verranno eliminati anche i suoi collegamenti.')) return;
    run(async () => { await api("DELETE", "/api/admin/nodes/" + id); closeNode(); }, "Punto eliminato");
  });

  // ── Mappa ────────────────────────────────────────────────────────────
  function initMap() {
    const floor = state.floors[0];
    if (!floor || state.map || state.view !== "punti") return;
    const bounds = [[0, 0], [floor.height, floor.width]];
    state.map = L.map("admin-map", { crs: L.CRS.Simple, minZoom: -3, maxZoom: 2, zoomSnap: 0.25, attributionControl: false });
    L.imageOverlay($("admin-map").dataset.staticBase + floor.image_path, bounds).addTo(state.map);
    state.map.fitBounds(bounds, { padding: [20, 20] });
    state.layer = L.layerGroup().addTo(state.map);
    // Clic su un punto vuoto: posizione del punto aperto, oppure un nuovo punto lì.
    state.map.on("click", (ev) => {
      const p = fromLatLng(ev.latlng, floor.height);
      if ($("node-form").hidden) newNode(toM(p.x), toM(p.y));
      else { $("node-x").value = toM(p.x); $("node-y").value = toM(p.y); showPicker(); }
    });
  }

  function showPicker() {
    if (!state.map || $("node-x").value === "" || $("node-y").value === "") return;
    const ll = toLatLng(toPx(Number($("node-x").value)), toPx(Number($("node-y").value)), state.floors[0].height);
    if (!state.picker) {
      state.picker = L.circleMarker(ll, { radius: 13, color: "#B42318", weight: 3, fillOpacity: 0, interactive: false }).addTo(state.map);
    } else state.picker.setLatLng(ll);
  }

  function drawMap() {
    if (!state.map) return;
    const floor = state.floors[0];
    state.layer.clearLayers();
    const byId = new Map(state.nodes.map((n) => [n.id, n]));
    const onFloor = (n) => n && n.floor_id === floor.id;

    for (const e of state.edges) {
      const a = byId.get(e.from_node), b = byId.get(e.to_node);
      if (!onFloor(a) || !onFloor(b)) continue;
      L.polyline([toLatLng(a.x, a.y, floor.height), toLatLng(b.x, b.y, floor.height)],
        e.enabled ? { color: "#6B7A8D", weight: 3, opacity: .8 } : { color: "#B42318", weight: 3, dashArray: "6 6" })
        .addTo(state.layer);
    }
    for (const n of state.nodes) {
      if (!onFloor(n)) continue;
      const selected = n.id === state.selectedId;
      const m = L.circleMarker(toLatLng(n.x, n.y, floor.height), {
        radius: selected ? 9 : (n.type === "corridor" ? 5 : 7), color: "#fff", weight: 2,
        fillColor: n.enabled ? "#1D7480" : "#A7B2C0", fillOpacity: 1,
        bubblingMouseEvents: false,   // il clic sul punto non deve crearne uno nuovo
      }).addTo(state.layer);
      m.bindTooltip(n.name);
      m.on("click", () => openNode(n));
    }
    showPicker();
  }

  // ── Collegamenti ─────────────────────────────────────────────────────
  function renderEdges() {
    const q = $("edge-search").value.trim().toLowerCase();
    const list = state.edges.filter((e) => !q || (e.from_name + " " + e.to_name).toLowerCase().includes(q));
    const closed = state.edges.filter((e) => !e.enabled).length;
    $("edge-count").textContent = state.edges.length + (closed ? " · " + closed + " chiusi" : "");
    $("edges-body").replaceChildren(...list.map((e) => {
      const name = e.from_name + " ↔ " + e.to_name;
      const weight = el("input", { type: "number", step: "any", min: "0", value: String(toM(e.weight)), ariaLabel: "Lunghezza in metri: " + name });
      weight.addEventListener("change", () =>
        run(() => api("PATCH", "/api/admin/edges/" + e.id, { weight: toPx(Number(weight.value)) }), "Lunghezza aggiornata"));
      const toggle = switchEl(!!e.enabled, "Collegamento aperto: " + name, (on) =>
        run(() => api("PATCH", "/api/admin/edges/" + e.id, { enabled: on }), on ? "Collegamento riaperto" : "Collegamento chiuso"));
      return el("tr", { className: e.enabled ? "" : "muted-row" },
        el("td", {}, el("b", {}, e.from_name), " ↔ ", el("b", {}, e.to_name)),
        el("td", {}, weight),
        el("td", {}, el("span", { className: "state-cell" }, toggle, el("span", { className: "state-label" }, e.enabled ? "Aperto" : "Chiuso"))),
        el("td", { className: "right" }, el("div", { className: "row-actions" },
          el("button", { type: "button", className: "btn btn-sm", textContent: "Elimina",
            onclick: () => { if (confirm("Eliminare il collegamento " + name + "?")) run(() => api("DELETE", "/api/admin/edges/" + e.id), "Collegamento eliminato"); } }))));
    }));
  }
  $("edge-search").addEventListener("input", renderEdges);

  $("edge-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const payload = { from_node: Number($("edge-from").value), to_node: Number($("edge-to").value) };
    if ($("edge-weight").value !== "") payload.weight = toPx(Number($("edge-weight").value));
    run(async () => {
      await api("POST", "/api/admin/edges", payload);
      $("edge-weight").value = "";
    }, "Collegamento aggiunto");   // 400/409 -> messaggio del server
  });

  // ── Planimetria ──────────────────────────────────────────────────────
  // Si inserisce la larghezza REALE dell'edificio (in metri): la scala (pixel per metro) se ne ricava.
  function renderFloorSettings() {
    const f = state.floors[0];
    if (!f) return;
    $("floor-width-m").value = String(Math.round((f.width / f.px_per_meter) * 100) / 100);
    $("floor-north").value = String(Math.round(f.north_offset_deg * 10) / 10);
    const img = $("floor-preview");
    const src = img.dataset.staticBase + f.image_path;
    if (img.getAttribute("src") !== src) img.src = src;
    $("floor-preview-cap").textContent = f.name + " · " + f.width + " × " + f.height + " pixel";
    $("floor-size-out").textContent = "Scala attuale: " + f.px_per_meter.toFixed(2) + " pixel per metro · altezza reale circa " +
      Math.round(f.height / f.px_per_meter) + " m.";
  }

  $("floor-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const f = state.floors[0];
    const meters = Number($("floor-width-m").value);
    if (!(meters > 0)) { window.toast("Inserisci la larghezza reale in metri", true); return; }
    run(() => api("PATCH", "/api/admin/floors/" + f.id, {
      px_per_meter: f.width / meters,
      north_offset_deg: Number($("floor-north").value),
    }), "Planimetria aggiornata");
  });

  $("logout-btn").addEventListener("click", async () => {
    if (!confirmLeave()) return;
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    } catch (err) { /* anche senza rete si torna al login: la sessione scade comunque */ }
    location.replace("/login?uscito=1");   // replace: "indietro" non riporta all'admin
  });

  // Se c'è un punto aperto in modifica, chiede prima di uscire.
  function confirmLeave() {
    const form = $("node-form");
    return !form || form.hidden || window.confirm("Hai un punto aperto in modifica: le modifiche non salvate andranno perse. Uscire?");
  }

  loadAll()
    .then(() => showView(location.hash.slice(1)))
    .catch((err) => { showView(location.hash.slice(1)); window.toast(err.message, true); });
})();
