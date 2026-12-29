// Esegui con:  node tests/particles.test.js
// Prove del filtro a particelle su piante semplici (10 px = 1 m; bussola: 0 = Nord = verso l'alto, 90 = Est).
const assert = require("assert");
const { createParticleFilter } = require("../static/js/particles.js");
const { createGuide } = require("../static/js/guidance.js");

const PPM = 10;
const seg = (ax, ay, bx, by) => ({ ax, ay, bx, by });
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) / PPM;   // metri
// Cammino "vero": passi di lunghezza realM nella direzione headingDeg.
function walk(truth, headingDeg, realM) {
  const a = (headingDeg * Math.PI) / 180;
  truth.x += realM * PPM * Math.sin(a);
  truth.y -= realM * PPM * Math.cos(a);
}

// 1. Corridoio a L, passo sbagliato: l'utente fa passi da 0,8 m ma l'app pensa 0,7 m.
//    Senza mappa l'errore resta; con il filtro la curva lo corregge.
{
  const L = [seg(0, 0, 200, 0), seg(200, 0, 200, -100)];
  const pf = createParticleFilter({ segments: L, pxPerMeter: PPM, stepLengthM: 0.7, seed: 7 });
  pf.reset(0, 0, 0.3);
  const truth = { x: 0, y: 0 }, dr = { x: 0, y: 0 };
  for (let i = 0; i < 25; i++) { walk(truth, 90, 0.8); walk(dr, 90, 0.7); pf.step(90); }
  for (let i = 0; i < 12; i++) { walk(truth, 0, 0.8); walk(dr, 0, 0.7); pf.step(0); }
  const errPF = dist(pf.estimate, truth), errDR = dist(dr, truth);
  assert(errDR > 2.5, "senza mappa l'errore dovrebbe essere grande: " + errDR.toFixed(2));
  assert(errPF < 1.5, "il filtro dovrebbe correggere dopo la curva: " + errPF.toFixed(2) + " m");
}

// 2. Due corridoi paralleli a 6 m: si parte senza sapere in quale. Solo quello di sopra
//    ha una diramazione a Nord: girando lì, le ipotesi nell'altro muoiono.
{
  const P2 = [seg(0, 0, 200, 0), seg(0, 60, 200, 60), seg(0, 0, 0, 60), seg(100, 0, 100, -80)];
  const pf = createParticleFilter({ segments: P2, pxPerMeter: PPM, stepLengthM: 0.7, seed: 3 });
  pf.reset(50, 30, 4);                       // incertezza grande: ipotesi in entrambi i corridoi
  const sopra = pf.particles.filter((p) => Math.abs(p.y) < 20).length;
  const sotto = pf.particles.filter((p) => Math.abs(p.y - 60) < 20).length;
  assert(sopra > 30 && sotto > 30, `all'inizio entrambi i corridoi sono possibili (${sopra} / ${sotto})`);
  const truth = { x: 50, y: 0 };
  for (let i = 0; i < 7; i++) { walk(truth, 90, 0.7); pf.step(90); }
  for (let i = 0; i < 8; i++) { walk(truth, 0, 0.7); pf.step(0); }
  const e = pf.estimate;
  assert(Math.abs(e.x - 100) < 20 && e.y < -30, "dopo la svolta resta solo il corridoio giusto: " + JSON.stringify(e));
  assert(pf.particles.every((p) => p.y < 20), "nessuna ipotesi rimasta nel corridoio di sotto");
  assert(dist(e, truth) < 1.5, "stima vicina alla posizione vera: " + dist(e, truth).toFixed(2) + " m");
}

// 3. Bussola storta di 12° in un corridoio lungo 30 m: senza mappa si finirebbe 6 m di lato;
//    con il filtro si resta nel corridoio.
{
  const C = [seg(0, 0, 300, 0)];
  const pf = createParticleFilter({ segments: C, pxPerMeter: PPM, stepLengthM: 0.7, seed: 11 });
  pf.reset(0, 0, 0.3);
  const truth = { x: 0, y: 0 }, dr = { x: 0, y: 0 };
  for (let i = 0; i < 40; i++) { walk(truth, 90, 0.7); walk(dr, 102, 0.7); pf.step(102); }
  assert(Math.abs(dr.y) / PPM > 5, "senza mappa si va di lato");
  assert(Math.abs(pf.estimate.y) <= 15, "il filtro resta nel corridoio: y = " + pf.estimate.y.toFixed(1));
  assert(dist(pf.estimate, truth) < 3, "lungo il corridoio l'errore resta piccolo: " + dist(pf.estimate, truth).toFixed(2) + " m");
}

// 4. Bussola impazzita verso il muro: tutte le ipotesi toccano il muro, il filtro lo segnala
//    e la stima resta nel corridoio, dove era.
{
  const C = [seg(0, 0, 300, 0)];
  const pf = createParticleFilter({ segments: C, pxPerMeter: PPM, seed: 5 });
  pf.reset(100, 0, 0.3);
  for (let i = 0; i < 8; i++) pf.step(0);
  assert(pf.recovered, "deve segnalare che nessuna ipotesi è compatibile");
  assert(Math.abs(pf.estimate.y) <= 15 && Math.abs(pf.estimate.x - 100) < 30, "resta nel corridoio, vicino: " + JSON.stringify(pf.estimate));
  pf.step(90);
  assert(!pf.recovered, "al passo buono successivo torna normale");
}

// 5. Integrazione con la guida: stessa interfaccia, freccia e arrivo come sempre.
{
  const nodes = new Map([
    [1, { x: 0, y: 0, name: "Ingresso" }],
    [2, { x: 200, y: 0, name: "Incrocio" }],
    [3, { x: 200, y: -100, name: "Aula" }],
    [4, { x: 400, y: 0, name: "Fondo" }],
  ]);
  const segments = [seg(0, 0, 200, 0), seg(200, 0, 200, -100), seg(200, 0, 400, 0)];
  // 5a. Si arriva all'aula anche con passi più lunghi del previsto.
  const g = createGuide({ path: [1, 2, 3], nodes, pxPerMeter: PPM, stepLengthM: 0.7, positioning: "particelle", segments, seed: 9 });
  assert.strictEqual(g.state.method, "particelle");
  assert.strictEqual(g.update(90).nextName, "Incrocio");
  for (let i = 0; i < 25; i++) g.step(90);           // 25 passi veri da 0,8 m = 20 m
  let arrived = false;
  for (let i = 0; i < 20 && !arrived; i++) { g.step(0); arrived = g.update(0).arrived; }
  assert(arrived, "deve arrivare all'aula");
  // 5b. QR: la posizione riparte esattamente dal nodo.
  assert.strictEqual(g.setPositionToNode(2), true);
  assert(Math.abs(g.state.s - 200) < 1e-9 && dist(g.state.pos, { x: 200, y: 0 }) < 1.5);
  // 5c. Fuori percorso: il percorso va al Fondo (Est) ma si gira verso l'aula (Nord).
  const h = createGuide({ path: [1, 2, 4], nodes, pxPerMeter: PPM, stepLengthM: 0.7, positioning: "particelle", segments, seed: 4 });
  for (let i = 0; i < 29; i++) h.step(90);
  assert.strictEqual(h.state.offRouteNode, null, "sul percorso non è fuori percorso");
  for (let i = 0; i < 10; i++) h.step(0);
  assert.strictEqual(h.state.offRouteNode, 3, "fuori percorso: il nodo più vicino è l'aula");
  // 5d. Senza bussola si usa il metodo di sempre (passi in avanti lungo il percorso).
  const k = createGuide({ path: [1, 2, 4], nodes, pxPerMeter: PPM, stepLengthM: 0.7, positioning: "particelle", segments });
  k.step(null);
  assert(Math.abs(k.state.s - 7) < 1e-9, "senza bussola un passo avanti lungo il percorso");
  // 5e. Senza l'opzione la guida è quella originale.
  assert.strictEqual(createGuide({ path: [1, 2, 4], nodes, pxPerMeter: PPM }).state.method, "percorso");
  // 5f. Misto: la posizione la decide il metodo di sempre, il filtro controlla solo la strada.
  const opt = { nodes, pxPerMeter: PPM, stepLengthM: 0.7, segments, seed: 4 };
  const old = createGuide({ path: [1, 2, 4], ...opt }), mix = createGuide({ path: [1, 2, 4], ...opt, positioning: "misto" });
  assert.strictEqual(mix.state.method, "misto");
  for (let i = 0; i < 20; i++) { old.step(90); mix.step(90); }
  assert(Math.abs(mix.state.s - old.state.s) < 1e-9 && dist(mix.state.pos, old.state.pos) < 1e-9, "stessa posizione del metodo di sempre");
  assert.strictEqual(mix.state.offRouteNode, null, "sul percorso: nessun allarme");
  const wrong = createGuide({ path: [1, 2, 4], ...opt, positioning: "misto" });
  for (let i = 0; i < 29; i++) wrong.step(90);
  for (let i = 0; i < 10; i++) wrong.step(0);
  assert.strictEqual(wrong.state.offRouteNode, 3, "misto: si accorge della strada sbagliata");
}

console.log("particles.js: tutti i test OK");
