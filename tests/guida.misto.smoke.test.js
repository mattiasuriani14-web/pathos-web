// Esegui con:  node tests/guida.misto.smoke.test.js
// Metodo "misto" nella pagina: chi sbaglia strada riceve un percorso nuovo che parte da dove è.
const assert = require("assert");
globalThis.window = globalThis;
require("../static/js/routing.js");
require("../static/js/particles.js");
require("../static/js/guidance.js");

const els = {};
const stub = (id) => (els[id] ||= {
  id, style: {}, dataset: {}, h: {}, value: "", textContent: "", hidden: false, checked: true,
  classList: { on: false, toggle(_c, v) { this.on = v; } },
  addEventListener(ev, fn) { this.h[ev] = fn; },
  replaceChildren(...kids) { this.kids = kids; },
});
const docHandlers = {};
const fakeEl = () => ({ style: {}, dataset: {}, classList: { toggle() {} }, append() {}, setAttribute() {}, removeAttribute() {} });
globalThis.matchMedia = () => ({ matches: false });   // telefono: niente layout da PC
globalThis.document = { getElementById: stub, createElement: fakeEl, addEventListener: (ev, fn) => { docHandlers[ev] = fn; } };
let fakeNow = 1000;
Date.now = () => fakeNow;
const spoken = [];
globalThis.SpeechSynthesisUtterance = function (t) { this.text = t; };
globalThis.speechSynthesis = { cancel() {}, speak: (u) => spoken.push(u.text) };
globalThis.location = { search: "?from=1&to=6&metodo=misto" };
const toasts = [];
globalThis.toast = (m, err) => toasts.push([m, !!err]);

// Dati identici al seed (ing=1, ca=2, cb=3, a1=4, a2=5, lab=6, rossi=7)
const N = (id, name, type, x, y) => ({ id, name, type, x, y, floor_id: 1, enabled: 1 });
const nodes = [N(1, "Ingresso", "entrance", 100, 300), N(2, "Corridoio A", "corridor", 300, 300),
  N(3, "Corridoio B", "corridor", 600, 300), N(4, "Aula 1", "room", 300, 150),
  N(5, "Aula 2", "room", 600, 150), N(6, "Laboratorio Reti", "room", 900, 300),
  N(7, "Studio Prof. Rossi", "office", 600, 450)];
const d = (a, b) => Math.hypot(nodes[a - 1].x - nodes[b - 1].x, nodes[a - 1].y - nodes[b - 1].y);
const edges = [[1, 2], [2, 3], [2, 4], [3, 5], [3, 6], [3, 7]].map(([a, b], i) =>
  ({ id: i + 1, from_node: a, to_node: b, weight: d(a, b), enabled: 1 }));
globalThis.fetch = async () => ({ ok: true, json: async () => ({ floors: [{ id: 1, width: 1000, height: 600 }], nodes, edges }) });

const store = {};
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
let awake = 0, released = 0;
globalThis.PathOSSensors = {
  keepAwake: async () => { awake++; return true; },
  releaseAwake: async () => { released++; },
  startCompass: async (cb) => cb(45),
  startSteps: async (cb) => cb(1),
  startQr: async () => {}, stopQr: async () => {},
};


(async () => {
  require("../static/js/guida.js");
  await new Promise((r) => setTimeout(r, 20));          // attende il fetch iniziale
  const text = (id) => els[id].textContent;
  assert.ok(toasts.some(([m]) => m.startsWith("Metodo: misto")), "avvisa che il metodo è misto");
  assert.strictEqual(text("distance"), "80");
  const passo = (deg, n) => { els["heading-range"].value = String(deg); els["heading-range"].h.input();
    for (let i = 0; i < n; i++) els["step-btn"].h.click(); };
  passo(90, 28);                                         // 28 passi da 0,7 m verso Est: quasi al Corridoio A
  assert.ok(!toasts.some(([m]) => m === "Percorso ricalcolato"), "sul percorso giusto nessun ricalcolo");
  passo(0, 14);                                          // sbaglia: va a Nord verso l'Aula 1
  assert.ok(toasts.some(([m]) => m === "Percorso ricalcolato"), "si accorge della strada sbagliata");
  const opts = els["qr-sim-select"].kids.map((o) => o.textContent);
  assert.ok(!opts.includes("Tu sei qui"), "il punto provvisorio non compare tra i QR");
  assert.ok(text("route-title").startsWith("Tu sei qui → Laboratorio Reti"), "riparte da dove stima il filtro: " + text("route-title"));
  assert.notStrictEqual(text("distance"), "", "dà ancora indicazioni");
  console.log("guida.js (misto): tutti i test OK");
})().catch((e) => { console.error(e); process.exit(1); });
