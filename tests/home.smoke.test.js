// Esegui con:  node tests/home.smoke.test.js
// Esegue home.js con un finto "DOM": posizione, opzioni, ricerca, QR, avvio guida.
const assert = require("assert");
globalThis.window = globalThis;

const els = {};
const stub = (id) => (els[id] ||= {
  id, style: {}, dataset: {}, h: {}, value: "", textContent: "", hidden: false, disabled: false, title: "",
  classList: { set: new Set(), toggle(c, v) { v ? this.set.add(c) : this.set.delete(c); } },
  setAttribute(k, v) { this[k] = v; },
  focus() {}, closest: () => ({ contains: () => false }),
  addEventListener(ev, fn) { this.h[ev] = fn; },
  replaceChildren(...kids) { this.kids = kids; },
});
const mkEl = () => ({ children: [], append(...k) { this.children.push(...k); }, addEventListener(ev, fn) { this[ev] = fn; } });
const docH = {};
globalThis.document = { getElementById: stub, createElement: mkEl, addEventListener: (ev, fn) => { docH[ev] = fn; } };
const loc = {}; globalThis.location = loc;
const store = {};
globalThis.localStorage = { getItem: (k) => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } };
const toasts = []; globalThis.toast = (m, err) => toasts.push([m, !!err]);
const spoken = [];
globalThis.SpeechSynthesisUtterance = function (t) { this.text = t; };
globalThis.speechSynthesis = { cancel() {}, speak: (u) => spoken.push(u.text) };
let qrCb = null, stopped = 0;
globalThis.PathOSSensors = { startQr: async (_id, cb) => { qrCb = cb; }, stopQr: async () => { stopped++; } };

const nodes = [
  { id: 1, name: "Ingresso", type: "entrance" }, { id: 2, name: "Corridoio A", type: "corridor" },
  { id: 6, name: "Laboratorio Reti", type: "room" }, { id: 4, name: "Aula 1", type: "room" },
];
const searches = [];
globalThis.fetch = async (url) => {
  if (url.startsWith("/api/graph")) return { ok: true, json: async () => ({ nodes, edges: [] }) };
  const q = decodeURIComponent(url.split("q=")[1] || "");
  searches.push(q);
  return { ok: true, json: async () => ({ results: nodes.filter((n) => n.type !== "corridor" && n.name.toLowerCase().includes(q.toLowerCase())) }) };
};
const wait = (ms = 30) => new Promise((r) => setTimeout(r, ms));

(async () => {
  els["start-btn"] = stub("start-btn"); els["start-btn"].dataset.guideUrl = "/guida";
  require("../static/js/home.js");
  await wait();

  // posizione predefinita: ingresso; avvio bloccato finché manca la destinazione
  assert.strictEqual(els["pos-name"].textContent, "Ingresso");
  assert.strictEqual(els["start-btn"].disabled, true);

  // ricerca: a campo vuoto elenco completo (senza corridoi), poi filtro
  els["search-input"].h.focus(); await wait();
  assert.strictEqual(els.suggestions.hidden, false);
  assert.strictEqual(els.suggestions.kids.length, 3);
  els["search-input"].value = "lab"; els["search-input"].h.input(); await wait(260);
  assert.strictEqual(els.suggestions.kids.length, 1);
  assert.strictEqual(els.suggestions.kids[0].children[0].textContent, "Laboratorio Reti");

  // nessun risultato: riga informativa
  els["search-input"].value = "zzz"; els["search-input"].h.input(); await wait(260);
  assert.strictEqual(els.suggestions.kids.length, 1);
  assert.strictEqual(els.suggestions.kids[0].textContent, "Nessun risultato");
  els["search-input"].value = "lab"; els["search-input"].h.input(); await wait(260);

  // scelta destinazione
  els.suggestions.kids[0].click();
  assert.strictEqual(els["search-input"].value, "Laboratorio Reti");
  assert.strictEqual(els.suggestions.hidden, true);
  assert.strictEqual(els["start-btn"].disabled, false);

  // opzioni
  els["avoid-btn"].h.click();
  assert.ok(els["avoid-btn"].classList.set.has("active"));
  assert.strictEqual(store["pathos.avoidStairs"], "1");
  els["voice-btn"].h.click();
  assert.deepStrictEqual(spoken, ["Guida vocale attiva"]);

  // avvio guida
  els["start-btn"].h.click();
  assert.strictEqual(loc.href, "/guida?from=1&to=6&avoid=stairs&voice=1");

  // posizione scelta a mano (senza QR)
  els["pos-change-btn"].h.click();
  assert.strictEqual(els["pos-search"].hidden, false);
  assert.strictEqual(els["pos-box"].hidden, true);
  els["pos-input"].value = "aula 1"; els["pos-input"].h.input(); await wait(260);
  assert.strictEqual(els["pos-suggestions"].kids.length, 1);
  els["pos-suggestions"].kids[0].click();
  assert.strictEqual(els["pos-name"].textContent, "Aula 1");
  assert.strictEqual(store["pathos.position"], "4");
  assert.strictEqual(els["pos-search"].hidden, true);
  els["pos-change-btn"].h.click(); els["pos-cancel"].h.click();        // annulla: non cambia nulla
  assert.strictEqual(els["pos-name"].textContent, "Aula 1");
  assert.strictEqual(els["pos-box"].hidden, false);

  // QR: posizione
  await els["scan-btn"].h.click(); assert.strictEqual(els["scanner-modal"].hidden, false);
  await qrCb(2, "node");
  assert.strictEqual(els["pos-name"].textContent, "Corridoio A");
  assert.strictEqual(store["pathos.position"], "2");
  assert.strictEqual(els["scanner-modal"].hidden, true);

  // QR: destinazione
  await els["pos-scan-btn"].h.click();
  await qrCb(4, "dest");
  assert.strictEqual(els["search-input"].value, "Aula 1");

  // QR sconosciuto: un solo avviso, scanner resta aperto
  await els["scan-btn"].h.click();
  await qrCb(999, "node"); await qrCb(999, "node");
  assert.strictEqual(toasts.filter(([m]) => m === "QR non riconosciuto").length, 1);
  assert.strictEqual(els["scanner-modal"].hidden, false);
  await els["close-scanner"].h.click();
  assert.strictEqual(els["scanner-modal"].hidden, true);

  console.log("home.js: smoke test OK");
})().catch((e) => { console.error(e); process.exit(1); });
