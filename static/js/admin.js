// Dashboard admin: panoramica, segnalazioni, CRUD di nodi e archi + picker posizione su mappa Leaflet.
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

  const state = { floors: [], nodes: [], edges: [], reports: [], stats: null, map: null, layer: null, picker: null };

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

  // ── Rendering ────────────────────────────────────────────────────────
  function renderAll() {
    renderOverview();
    renderReports();
    renderSelects();
    renderFloorSettings();
    renderNodesTable();
    renderEdgesTable();
    drawMap();
  }

  function fillSelect(sel, items, keepValue) {
    const prev = keepValue ? sel.value : "";
    sel.replaceChildren(...items.map(([value, label]) => el("option", { value: String(value), textContent: label })));
    if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
  }

  function renderSelects() {
    fillSelect($("node-type"), Object.entries(TYPE_LABELS), true);
    fillSelect($("node-floor"), state.floors.map((f) => [f.id, f.name]), true);
    const byName = [...state.nodes].sort((a, b) => a.name.localeCompare(b.name, "it"));
    const opts = byName.map((n) => [n.id, n.name]);
    fillSelect($("edge-from"), opts, true);
    fillSelect($("edge-to"), opts, true);
  }

  // ── Panoramica ───────────────────────────────────────────────────────
  function renderOverview() {
    const st = state.stats;
    if (!st) return;
    $("kpi-nodes").textContent = String(st.nodes - st.nodes_off);
    $("kpi-nodes-sub").textContent = "su " + st.nodes + (st.nodes_off ? " · " + st.nodes_off + " disattivati" : "");
    $("kpi-edges").textContent = String(st.edges_off);
    $("kpi-edges-sub").textContent = "su " + st.edges + " collegamenti";
    $("kpi-reports").textContent = String(st.reports_open);
    $("kpi-reports-sub").textContent = st.reports_new ? st.reports_new + (st.reports_new === 1 ? " nuova" : " nuove") : "nessuna nuova";
    $("kpi-reports-box").classList.toggle("has-alert", st.reports_new > 0);
    $("kpi-trips").textContent = String(st.trips_7d);
    $("kpi-trips-sub").textContent = st.trips_total + " in totale";

    // Grafico a barre: ogni giorno è alto in proporzione al giorno con più percorsi.
    const max = Math.max(1, ...st.trips_by_day.map((d) => d.trips));
    const days = st.trips_by_day;
    $("trips-chart").setAttribute("aria-label", "Percorsi avviati negli ultimi 7 giorni: " +
      days.map((d) => dayLabel(d.day) + " " + d.trips).join(", "));
    $("trips-chart").replaceChildren(...days.map((d, i) => {
      const fill = el("div", { className: "bar-fill" });
      fill.style.height = Math.round((d.trips / max) * 100) + "%";
      return el("div", { className: "bar" + (i === days.length - 1 ? " today" : "") },
        el("span", { className: "bar-num" }, String(d.trips)), fill,
        el("span", { className: "bar-day" }, i === days.length - 1 ? "Oggi" : dayLabel(d.day)));
    }));

    const top = $("top-dest");
    top.replaceChildren(...st.top_destinations.map((t) => el("li", {},
      el("span", { className: "top-name" }, t.name),
      el("span", { className: "top-count" }, t.trips + (t.trips === 1 ? " percorso" : " percorsi")))));
    if (!st.top_destinations.length) top.replaceChildren(el("li", { className: "muted" }, "Ancora nessun percorso."));
  }

  // "2026-12-02" -> "mer 2"  (le date arrivano dal server in UTC)
  function dayLabel(iso) {
    const d = new Date(iso + "T12:00:00Z");
    return d.toLocaleDateString("it-IT", { weekday: "short", day: "numeric", timeZone: "UTC" });
  }

  // "2026-12-02 15:04:00" (UTC) -> data e ora locali
  function whenLabel(utc) {
    const d = new Date(utc.replace(" ", "T") + "Z");
    return isNaN(d) ? utc : d.toLocaleString("it-IT", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  }

  // ── Segnalazioni ─────────────────────────────────────────────────────
  function renderReports() {
    const filter = $("reports-filter").value;
    const rows = state.reports.filter((r) =>
      filter === "all" ? true : filter === "open" ? r.status !== "risolta" : r.status === filter);
    $("reports-empty").hidden = rows.length > 0;
    $("reports-body").replaceChildren(...rows.map((r) => {
      const status = el("select", { className: "status-select status status-" + r.status,
        ariaLabel: "Stato della segnalazione " + r.id });
      for (const [value, label] of Object.entries(STATUS_LABELS)) {
        status.append(el("option", { value, textContent: label, selected: value === r.status }));
      }
      status.addEventListener("change", () =>
        run(() => api("PATCH", "/api/admin/reports/" + r.id, { status: status.value }), "Stato aggiornato"));

      const actions = el("td", { className: "actions" });
      if (r.node_id != null) {
        // Un clic per chiudere (o riaprire) il punto segnalato: i percorsi lo evitano.
        const off = !r.node_enabled;
        actions.append(el("button", { type: "button", className: "btn-sm" + (off ? "" : " btn-danger"),
          textContent: off ? "Riattiva punto" : "Disattiva punto",
          onclick: () => run(() => api("PATCH", "/api/admin/nodes/" + r.node_id, { enabled: off }),
            off ? "Punto riattivato" : "Punto disattivato: i percorsi lo evitano") }));
      }
      actions.append(el("button", { type: "button", className: "btn-sm", textContent: "Elimina",
        onclick: () => { if (confirm("Eliminare la segnalazione?")) run(() => api("DELETE", "/api/admin/reports/" + r.id), "Segnalazione eliminata"); } }));

      return el("tr", { className: r.status === "risolta" ? "off" : "" },
        el("td", { className: "when" }, whenLabel(r.created_at)),
        el("td", {}, REPORT_LABELS[r.category] || r.category),
        el("td", {}, r.node_name ? r.node_name + (r.node_enabled ? "" : " (disattivato)") : "–"),
        el("td", { className: "note" }, r.note || ""),
        el("td", {}, status),
        actions);
    }));
  }
  $("reports-filter").addEventListener("change", renderReports);

  // ── Metri <-> pixel ──────────────────────────────────────────────────
  // Nel database le coordinate sono in pixel della planimetria; l'admin ragiona in METRI.
  // La scala è quella del piano (px_per_meter): metri = pixel / scala.
  const scale = () => (state.floors[0] ? state.floors[0].px_per_meter : 1);
  const toM = (px) => Math.round((px / scale()) * 10) / 10;      // 1 decimale (10 cm)
  const toPx = (m) => m * scale();

  function renderNodesTable() {
    const body = $("nodes-body");
    body.replaceChildren(...state.nodes.map((n) => {
      const toggle = el("input", { type: "checkbox", checked: !!n.enabled, title: "Abilita/disabilita",
        ariaLabel: "Punto attivo: " + n.name });
      toggle.addEventListener("change", () =>
        run(() => api("PATCH", "/api/admin/nodes/" + n.id, { enabled: toggle.checked })));
      return el("tr", { className: n.enabled ? "" : "off" },
        el("td", {}, String(n.id)),
        el("td", {}, n.name),
        el("td", {}, el("span", { className: "tag" }, TYPE_LABELS[n.type] || n.type)),
        el("td", {}, String(toM(n.x))),
        el("td", {}, String(toM(n.y))),
        el("td", {}, n.contact || ""),
        el("td", {}, toggle),
        el("td", { className: "actions" },
          el("button", { type: "button", className: "btn-sm", textContent: "Modifica", onclick: () => editNode(n) }),
          el("button", { type: "button", className: "btn-sm btn-danger", textContent: "Elimina", onclick: () => deleteNode(n) })));
    }));
  }

  function renderEdgesTable() {
    const body = $("edges-body");
    body.replaceChildren(...state.edges.map((e) => {
      const weight = el("input", { type: "number", step: "any", min: "0", value: String(toM(e.weight)),
        ariaLabel: "Lunghezza in metri: " + e.from_name + " - " + e.to_name });
      weight.addEventListener("change", () =>
        run(() => api("PATCH", "/api/admin/edges/" + e.id, { weight: toPx(Number(weight.value)) }), "Lunghezza aggiornata"));
      const toggle = el("input", { type: "checkbox", checked: !!e.enabled, title: "Abilita/disabilita",
        ariaLabel: "Collegamento attivo: " + e.from_name + " - " + e.to_name });
      toggle.addEventListener("change", () =>
        run(() => api("PATCH", "/api/admin/edges/" + e.id, { enabled: toggle.checked })));
      return el("tr", { className: e.enabled ? "" : "off" },
        el("td", {}, e.from_name + " ↔ " + e.to_name),
        el("td", {}, weight),
        el("td", {}, toggle),
        el("td", { className: "actions" },
          el("button", { type: "button", className: "btn-sm btn-danger", textContent: "Elimina", onclick: () => deleteEdge(e) })));
    }));
  }

  // ── Mappa (picker posizione + anteprima del grafo) ───────────────────
  function initMap() {
    const floor = state.floors[0];
    if (!floor || state.map) return;
    const bounds = [[0, 0], [floor.height, floor.width]];
    state.map = L.map("admin-map", { crs: L.CRS.Simple, minZoom: -3, maxZoom: 2, zoomSnap: 0.25, attributionControl: false });
    L.imageOverlay($("admin-map").dataset.staticBase + floor.image_path, bounds).addTo(state.map);
    state.map.fitBounds(bounds);
    state.layer = L.layerGroup().addTo(state.map);
    state.map.on("click", (ev) => {
      const p = fromLatLng(ev.latlng, floor.height);
      $("node-x").value = toM(p.x);
      $("node-y").value = toM(p.y);
      showPicker();
    });
  }

  function showPicker() {
    const floor = state.floors[0];
    const x = toPx(Number($("node-x").value)), y = toPx(Number($("node-y").value));
    if ($("node-x").value === "" || $("node-y").value === "") return;
    const ll = toLatLng(x, y, floor.height);
    if (!state.picker) {
      state.picker = L.circleMarker(ll, { radius: 11, color: "#FF3B30", weight: 3, fillOpacity: 0 }).addTo(state.map);
    } else state.picker.setLatLng(ll);
  }

  function drawMap() {
    initMap();
    if (!state.map) return;
    const floor = state.floors[0];
    state.layer.clearLayers();
    const byId = new Map(state.nodes.map((n) => [n.id, n]));
    const onFloor = (n) => n && n.floor_id === floor.id;

    for (const e of state.edges) {
      const a = byId.get(e.from_node), b = byId.get(e.to_node);
      if (!onFloor(a) || !onFloor(b)) continue;
      L.polyline([toLatLng(a.x, a.y, floor.height), toLatLng(b.x, b.y, floor.height)],
        e.enabled ? { color: "#64748B", weight: 3 } : { color: "#FF3B30", weight: 3, dashArray: "6 6" })
        .addTo(state.layer);
    }
    for (const n of state.nodes) {
      if (!onFloor(n)) continue;
      const m = L.circleMarker(toLatLng(n.x, n.y, floor.height), {
        radius: 7, color: "#fff", weight: 2, fillColor: n.enabled ? "#238A96" : "#94A3B8",
        fillOpacity: 1, bubblingMouseEvents: false, // il click sul nodo non deve "piazzare" un nuovo punto
      }).addTo(state.layer);
      m.bindTooltip(n.name);
      m.on("click", () => editNode(n));
    }
  }

  // ── Form nodo (crea / modifica) ──────────────────────────────────────
  function editNode(n) {
    $("node-id").value = n.id;
    $("node-name").value = n.name;
    $("node-type").value = n.type;
    $("node-floor").value = String(n.floor_id);
    $("node-x").value = toM(n.x);
    $("node-y").value = toM(n.y);
    $("node-contact").value = n.contact || "";
    $("node-desc").value = n.description || "";
    $("node-enabled").checked = !!n.enabled;
    $("node-save").textContent = "Salva modifiche";
    showPicker();
    $("node-form").scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function resetNodeForm() {
    $("node-form").reset();
    $("node-id").value = "";
    $("node-enabled").checked = true;
    $("node-save").textContent = "Aggiungi nodo";
    if (state.picker) { state.picker.remove(); state.picker = null; }
  }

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
      resetNodeForm();
    }, id ? "Nodo aggiornato" : "Nodo aggiunto");
  });
  $("node-reset").addEventListener("click", resetNodeForm);

  function deleteNode(n) {
    if (!confirm('Eliminare "' + n.name + '"? Verranno eliminati anche i suoi archi.')) return;
    run(() => api("DELETE", "/api/admin/nodes/" + n.id), "Nodo eliminato");
  }

  // ── Dimensioni reali e orientamento della planimetria ────────────────
  // Si inserisce la larghezza REALE dell'edificio (in metri): la scala (pixel per metro) se ne ricava.
  function renderFloorSettings() {
    const f = state.floors[0];
    if (!f) return;
    $("floor-width-m").value = String(Math.round((f.width / f.px_per_meter) * 100) / 100);
    $("floor-north").value = String(Math.round(f.north_offset_deg * 10) / 10);
    $("floor-size-out").textContent = "Scala: " + f.px_per_meter.toFixed(2) + " pixel per metro · altezza reale circa " +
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

  // ── Archi ────────────────────────────────────────────────────────────
  $("edge-form").addEventListener("submit", (e) => {
    e.preventDefault();
    const payload = { from_node: Number($("edge-from").value), to_node: Number($("edge-to").value) };
    if ($("edge-weight").value !== "") payload.weight = toPx(Number($("edge-weight").value));
    run(async () => {
      await api("POST", "/api/admin/edges", payload);
      $("edge-weight").value = "";
    }, "Arco aggiunto"); // 400/409 -> toast con il messaggio del server
  });

  function deleteEdge(e) {
    if (!confirm("Eliminare il collegamento " + e.from_name + " ↔ " + e.to_name + "?")) return;
    run(() => api("DELETE", "/api/admin/edges/" + e.id), "Arco eliminato");
  }

  $("logout-btn").addEventListener("click", async () => {
    await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
    location.href = "/login";
  });

  loadAll().catch((err) => window.toast(err.message, true));
})();
