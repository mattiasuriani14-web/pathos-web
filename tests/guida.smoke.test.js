// Esegui con:  node tests/guida.smoke.test.js
// Esegue guida.js con un finto "DOM" per scovare errori di battitura o di logica.
const assert = require("assert");
globalThis.window = globalThis;
require("../static/js/routing.js");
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
globalThis.location = { search: "?from=1&to=6&voice=1" };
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
  assert.strictEqual(text("nav-target"), "Laboratorio Reti");
  assert.strictEqual(els.arrival.hidden, true);                    // non ancora arrivati
  assert.strictEqual(els["sensors-gate"].hidden, false);           // all'avvio: "Attiva la bussola"
  assert.strictEqual(els["sim-panel"].hidden, true);               // senza ?prova=1 i pannelli di prova restano nascosti
  assert.strictEqual(els["step-panel"].hidden, true);
  els["prova-btn"].h.click();                                      // il link "Modalità prova" li mostra
  assert.strictEqual(els["sim-panel"].hidden, false);
  els["prova-btn"].h.click();
  assert.strictEqual(els["sim-panel"].hidden, true);
  assert.strictEqual(text("distance"), "80");                       // 20+30+30 m
  assert.strictEqual(text("nav-hint"), "Gira a destra");            // telefono verso Nord, corridoio verso Est
  assert.strictEqual(els.arrow.style.transform, "rotate(90deg)");
  assert.strictEqual(els["qr-sim-select"].kids.length, 4);          // ingresso, A, B, lab

  // guida vocale: muta finché l'utente non tocca lo schermo, poi parla solo se cambia l'indicazione
  assert.deepStrictEqual(spoken, []);
  docHandlers.pointerdown();
  assert.deepStrictEqual(spoken, ["Guida vocale attiva"]);
  fakeNow += 3000;

  // slider: il telefono guarda a Est
  els["heading-range"].value = "90"; els["heading-range"].h.input();
  assert.strictEqual(text("nav-hint"), "Prosegui dritto");
  assert.strictEqual(els.arrow.classList.on, true);
  assert.strictEqual(text("heading-out"), "90°");
  assert.strictEqual(spoken[spoken.length - 1], "Prosegui dritto");

  // un passo
  els["step-btn"].h.click();
  assert.strictEqual(text("distance"), "79");

  // passo nella direzione opposta (telefono verso Ovest): si torna INDIETRO, la distanza risale
  els["heading-range"].value = "270"; els["heading-range"].h.input();
  els["step-btn"].h.click();
  assert.strictEqual(text("distance"), "80");
  els["heading-range"].value = "90"; els["heading-range"].h.input();

  // QR simulato sul corridoio B
  els["qr-sim-select"].value = "3"; els["qr-sim-btn"].h.click();
  assert.strictEqual(text("distance"), "30");
  assert.ok(text("nav-next").startsWith("Prossimo punto: Laboratorio Reti"));

  // QR su un nodo fuori dal percorso (Aula 2): ricalcola da lì
  els["qr-sim-select"].value = "5"; els["qr-sim-btn"].h.click();
  assert.ok(toasts.some(([m]) => m === "Percorso ricalcolato"));
  assert.strictEqual(text("distance"), "45");                       // 15 m + 30 m

  // sensori veri (stub): bussola a 45°, un passo
  await els["sensors-btn"].h.click();
  assert.ok(toasts.some(([m]) => m.startsWith("Sensori attivi")));
  assert.strictEqual(els["sensors-gate"].hidden, true);            // bussola attiva: si vede la guida
  assert.strictEqual(els["sensors-again"].hidden, true);
  // "Continua senza" e poi riattivazione
  els["sensors-again"].h.click();
  assert.strictEqual(els["sensors-gate"].hidden, false);
  els["gate-skip"].h.click();
  assert.strictEqual(els["sensors-gate"].hidden, true);
  assert.strictEqual(els["sensors-again"].hidden, false);
  assert.strictEqual(text("heading-out"), "45°");

  // bussola spenta
  els["compass-on"].checked = false; els["compass-on"].h.change();
  assert.ok(text("nav-hint").startsWith("Bussola non attiva"));
  els["compass-on"].checked = true; els["compass-on"].h.change();

  // ── lunghezza del passo ──
  assert.strictEqual(els["step-length"].value, "0.70");
  els["reset-btn"].h.click();                                                // ricomincia: 80 m
  els["heading-range"].value = "90"; els["heading-range"].h.input();
  els["step-length"].value = "1.5"; els["step-length-save"].h.click();
  assert.strictEqual(store["pathos.stepLengthM"], "1.5");                    // ricordato nel browser
  els["step-btn"].h.click(); els["step-btn"].h.click();
  assert.strictEqual(text("distance"), "77");                                // 80 - 2 x 1,5
  els["step-length"].value = "5"; els["step-length-save"].h.click();         // valore assurdo
  assert.ok(toasts.some(([m, err]) => m.startsWith("Valore non plausibile") && err));
  assert.strictEqual(store["pathos.stepLengthM"], "1.5");                    // invariato
  // schermo sempre acceso: richiesto all'avvio, rilasciato all'arrivo
  assert.ok(awake >= 1);
  assert.strictEqual(text("awake-out"), "Schermo sempre acceso: attivo");

  // cammino fino all'arrivo (bussola spenta: tutti i passi contano)
  els["compass-on"].checked = false; els["compass-on"].h.change();
  for (let i = 0; i < 300 && text("nav-hint") !== "Sei arrivato!"; i++) els["step-btn"].h.click();
  assert.strictEqual(text("nav-hint"), "Sei arrivato!");
  assert.strictEqual(els.arrival.hidden, false);                             // schermata d'arrivo
  assert.strictEqual(text("arrival-name"), "Laboratorio Reti");
  assert.strictEqual(text("distance"), "0");
  assert.ok(released >= 1);                                                  // arrivo: schermo libero di spegnersi

  // ricomincia
  els["reset-btn"].h.click();
  assert.strictEqual(text("distance"), "80");
  assert.strictEqual(els.arrival.hidden, true);                              // ricominciando sparisce

  console.log("guida.js: smoke test OK");
})().catch((e) => { console.error(e); process.exit(1); });
