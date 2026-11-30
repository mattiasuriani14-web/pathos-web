// Esegui con:  node tests/guidance.test.js
const assert = require("assert");
const { createGuide, createHeadingFilter, normalize } = require("../static/js/guidance.js");

// Corridoio dritto verso EST: 10 px = 1 m
const nodes = new Map([
  [1, { x: 100, y: 300, name: "Ingresso" }],
  [2, { x: 300, y: 300, name: "Corridoio A" }],
  [3, { x: 600, y: 300, name: "Corridoio B" }],
  [4, { x: 900, y: 300, name: "Lab" }],
]);
const make = (extra) => createGuide({ path: [1, 2, 3, 4], nodes, pxPerMeter: 10, ...extra });

// normalize
assert.strictEqual(normalize(270), -90);
assert.strictEqual(normalize(-180), 180);
assert.strictEqual(normalize(360), 0);

// Partenza: prossimo nodo a 20 m verso Est
let g = make();
let s = g.update(90);                       // il telefono guarda a Est
assert.strictEqual(s.distanceM, 20);
assert.strictEqual(s.remainingM, 80);
assert.strictEqual(s.arrowDeg, 0);
assert.strictEqual(s.hint, "Prosegui dritto");
assert.strictEqual(s.nextName, "Corridoio A");

// Il telefono guarda a Nord: il bersaglio è a DESTRA
s = g.update(0);
assert.strictEqual(s.arrowDeg, 90);
assert.strictEqual(s.hint, "Gira a destra");
// guarda a Sud: bersaglio a SINISTRA
assert.strictEqual(g.update(180).arrowDeg, -90);
assert.strictEqual(g.update(180).hint, "Gira a sinistra");
// guarda a Ovest: opposto
assert.strictEqual(g.update(270).arrowDeg, 180);
assert.ok(g.update(270).hint.startsWith("Girati"));

// Bussola spenta: usa l'alto della mappa come "avanti"
assert.strictEqual(g.update(null).arrowDeg, 90);

// Mappa ruotata: l'alto dell'immagine punta a EST (offset 90) -> la destra dell'immagine è SUD
g = make({ northOffsetDeg: 90 });
assert.strictEqual(g.update(180).arrowDeg, 0);

// Passi: la distanza scende di 0,7 m a passo
g = make();
g.step();
assert.ok(Math.abs(g.update(90).distanceM - 19.3) < 1e-9);

// Cammino fino in fondo: passa da tutti i nodi e arriva
g = make();
let steps = 0, seenNames = [];
while (!g.update(90).arrived && steps < 1000) {
  g.step(); steps++;
  const n = g.update(90).nextName;
  if (n && !seenNames.includes(n)) seenNames.push(n);
}
assert.ok(g.update(90).arrived);
assert.deepStrictEqual(seenNames.slice(0, 3), ["Corridoio A", "Corridoio B", "Lab"]);
assert.ok(steps > 100 && steps < 130, "attesi circa 80m / 0,7m = ~114 passi, trovati " + steps);
assert.strictEqual(g.update(90).hint, "Sei arrivato!");
g.step(); // dopo l'arrivo non succede nulla
assert.ok(g.update(90).arrived);

// Con la bussola: AVANTI se vai verso il bersaglio, INDIETRO se vai nella direzione opposta
g = make();
assert.strictEqual(g.step(270), false);                 // alla partenza non si può tornare indietro
assert.strictEqual(g.step(0), false);                   // di lato (90° di scarto): ignorato
for (let i = 0; i < 20; i++) assert.strictEqual(g.step(90), true);       // 14 m avanti
assert.ok(Math.abs(g.update(90).remainingM - 66) < 1e-9);                // 80 - 14
for (let i = 0; i < 7; i++) assert.strictEqual(g.step(270), true);       // 4,9 m INDIETRO
assert.ok(Math.abs(g.update(90).remainingM - 70.9) < 1e-9);              // la distanza risale
assert.strictEqual(g.step(0), false);                   // di lato: ancora ignorato
assert.strictEqual(g.step(30), true);                   // 60° di scarto: tollerato (avanti)
assert.strictEqual(g.step(null), true);                 // bussola spenta: conta in avanti
assert.strictEqual(g.step(), true);                     // senza argomento: come bussola spenta
for (let i = 0; i < 100; i++) g.step(270);              // indietro fino alla partenza e oltre...
assert.strictEqual(g.update(90).remainingM, 80);        // ...si ferma a 80 m, non va sotto lo zero
// con la mappa ruotata di 90° la direzione "giusta" cambia: il corridoio verso destra punta a Sud
g = make({ northOffsetDeg: 90 });
assert.strictEqual(g.step(90), false);                  // guardi a Est: sbagliato
assert.strictEqual(g.step(180), true);                  // guardi a Sud: giusto

// Si può tornare indietro anche oltre una curva
{
  const n3 = new Map([[1, { x: 100, y: 300 }], [2, { x: 300, y: 300 }], [3, { x: 300, y: 100 }]]);
  const c = createGuide({ path: [1, 2, 3], nodes: n3, pxPerMeter: 10 });
  for (let i = 0; i < 40; i++) c.step();                                  // oltre la curva (senza bussola)
  assert.ok(Math.abs(c.update(0).remainingM - 12) < 1e-9);
  for (let i = 0; i < 12; i++) assert.strictEqual(c.step(180), true);     // indietro verso la curva (Sud)
  assert.strictEqual(c.step(180), false);                                 // ora "indietro" è verso Ovest
  assert.strictEqual(c.step(270), true);                                  // verso Ovest sì
  assert.ok(c.update(0).remainingM > 12);
}

// Riallineamento col QR
g = make();
assert.strictEqual(g.setPositionToNode(3), true);
s = g.update(90);
assert.strictEqual(s.nextName, "Lab");
assert.strictEqual(s.distanceM, 30);
assert.strictEqual(g.setPositionToNode(99), false);   // nodo fuori dal percorso
assert.strictEqual(g.setPositionToNode(4), true);
assert.ok(g.update(90).arrived);

// Percorso con una curva: da (100,300) a (300,300) poi su verso (300,100)
const n2 = new Map([[1, { x: 100, y: 300 }], [2, { x: 300, y: 300 }], [3, { x: 300, y: 100 }]]);
g = createGuide({ path: [1, 2, 3], nodes: n2, pxPerMeter: 10 });
for (let i = 0; i < 40; i++) g.step();     // oltre il primo nodo
s = g.update(90);                           // guardo a Est, ma ora devo andare a NORD
// il nodo conta come raggiunto a 1,5 m, quindi la curva è leggermente "tagliata": circa -90°
assert.ok(Math.abs(s.arrowDeg + 90) <= 5, "freccia a sinistra, trovato " + s.arrowDeg);
assert.strictEqual(s.hint, "Gira a sinistra");

// Lunghezza del passo modificabile senza perdere la posizione
g = make();
g.setStepLengthM(1.0);
assert.ok(g.step());
assert.ok(Math.abs(g.update(90).remainingM - 79) < 1e-9);       // 80 - 1,0 m (non più 0,7)

// ── Filtro della bussola ──
{
  const diff = (a, b) => Math.abs(normalize(a - b));
  // il primo campione passa invariato; un valore costante resta costante
  let f = createHeadingFilter();
  assert.ok(diff(f.push(123, 0), 123) < 1e-9);
  for (let t = 16; t < 500; t += 16) assert.ok(diff(f.push(123, t), 123) < 1e-9);

  // passaggio per lo zero: 359° -> 1° converge a ~0°, MAI vicino a 180°
  f = createHeadingFilter(); f.push(359, 0);
  let out = 0;
  for (let t = 16; t <= 2000; t += 16) out = f.push(1, t);
  assert.ok(diff(out, 1) < 0.5, "atteso ~1°, trovato " + out);
  f = createHeadingFilter(); f.push(359, 0);
  assert.ok(diff(f.push(1, 16), 0) < 2, "a metà strada deve stare vicino a 0°, non a 180°");

  // rumore: alterna 80° e 100° (tremolio di ±10°) -> l'uscita resta vicina a 90°
  f = createHeadingFilter(); f.push(90, 0);
  let worst = 0;
  for (let i = 1; i < 200; i++) {
    const o = f.push(i % 2 ? 80 : 100, i * 16);
    if (i > 20) worst = Math.max(worst, diff(o, 90));
  }
  assert.ok(worst < 3, "il tremolio deve ridursi a meno di 3°, trovato " + worst);

  // segue una svolta vera: da 0° a 90° in circa mezzo secondo (non resta indietro)
  f = createHeadingFilter(); f.push(0, 0);
  for (let t = 16; t <= 1000; t += 16) out = f.push(90, t);
  assert.ok(diff(out, 90) < 3, "dopo 1 s deve aver quasi raggiunto 90°, trovato " + out);

  // reset
  f.reset();
  assert.ok(diff(f.push(200, 0), 200) < 1e-9);
}

// ── Zona dell'incrocio: il percorso è un flusso, la svolta arriva prima del centro ──
{
  // Corridoio verso EST di 10 m, poi svolta a DESTRA (verso SUD) per 10 m. 10 px = 1 m.
  const L = new Map([[1, { x: 0, y: 0, name: "A" }], [2, { x: 100, y: 0, name: "Incrocio" }],
                     [3, { x: 100, y: 100, name: "Aula" }]]);
  const g = createGuide({ path: [1, 2, 3], nodes: L, pxPerMeter: 10, stepLengthM: 1 });
  for (let i = 0; i < 6; i++) g.step(90);                  // 6 m verso Est: 4 m dall'incrocio
  assert.strictEqual(g.update(90).nextName, "Incrocio");
  assert.strictEqual(g.update(90).hint, "Prosegui dritto");
  g.step(90);                                               // 7 m: zona d'avviso (3 m)
  assert.strictEqual(g.update(90).hint, "All'incrocio gira a destra");   // avviso a parole...
  assert.strictEqual(g.update(90).arrowDeg, 0);             // ...freccia ancora lungo il corridoio
  assert.strictEqual(g.update(90).nextName, "Incrocio");
  g.step(90); g.step(90);                                   // 9 m: a 1 m dall'incrocio la freccia gira
  assert.strictEqual(g.update(90).hint, "Gira a destra");
  assert.strictEqual(g.update(90).nextName, "Aula");
  assert.ok(g.update(90).arrowDeg > 60);
  assert.strictEqual(g.step(180), false);                   // girato verso Sud: 1° passo = conferma
  assert.strictEqual(g.step(180), true);                    // 2° passo: riallineato all'incrocio + 2 passi
  assert.strictEqual(g.state.s, 120);
  // la destinazione invece richiede di arrivare entro 1,5 m
  assert.strictEqual(g.update(180).arrived, false);
  for (let i = 0; i < 9; i++) g.step(180);                  // 19 m su 20: a 1 m dall'Aula
  assert.strictEqual(g.update(180).arrived, true);
}

// ── Svolte come riallineamento automatico ──
{
  // Est per 10 m, poi a destra (Sud) per 10 m. 10 px = 1 m, passo 1 m.
  const L = new Map([[1, { x: 0, y: 0, name: "A" }], [2, { x: 100, y: 0, name: "Incrocio" }],
                     [3, { x: 100, y: 100, name: "Aula" }]]);
  const mk = () => createGuide({ path: [1, 2, 3], nodes: L, pxPerMeter: 10, stepLengthM: 1 });

  // APP AVANTI: l'app arriva all'incrocio ma tu continui dritto (verso Est) per altri 3 passi
  let g = mk();
  for (let i = 0; i < 13; i++) g.step(90);
  assert.strictEqual(g.state.s, 100);                       // non "entra" nel corridoio dopo
  let u = g.update(90);
  assert.strictEqual(u.hint, "Prosegui fino all'incrocio, poi gira a destra");
  assert.strictEqual(u.arrowDeg, 0);                        // freccia dritta, non verso destra
  assert.strictEqual(u.distanceM, null);
  g.step(180); g.step(180);                                 // ora giri davvero
  assert.strictEqual(g.state.s, 120);                       // riallineato: incrocio + 2 passi
  assert.strictEqual(g.update(180).hint, "Prosegui dritto");

  // APP INDIETRO: l'app ti crede 5 m prima dell'incrocio, ma tu hai già girato (verso Sud)
  g = mk();
  for (let i = 0; i < 5; i++) g.step(90);
  g.step(180); g.step(180);
  assert.strictEqual(g.state.s, 120);                       // salto all'incrocio + 2 passi

  // ...ma uno sguardo di lato per UN passo non fa saltare nulla
  g = mk();
  for (let i = 0; i < 5; i++) g.step(90);
  assert.strictEqual(g.step(180), false);
  g.step(90);
  assert.strictEqual(g.state.s, 60);

  // troppo lontano dall'incrocio (8 m): girarsi di lato non fa saltare
  g = mk();
  g.step(90); g.step(90);
  g.step(180); g.step(180);
  assert.strictEqual(g.state.s, 20);

  // il QR azzera tutto
  g = mk();
  for (let i = 0; i < 13; i++) g.step(90);
  g.setPositionToNode(2);
  assert.notStrictEqual(g.update(90).hint, "Prosegui fino all'incrocio, poi gira a destra");
}

// ── Freccia all'incrocio: segue subito chi gira, senza scatti ──
{
  const L = new Map([[1, { x: 0, y: 0, name: "A" }], [2, { x: 100, y: 0, name: "Incrocio" }],
                     [3, { x: 100, y: 100, name: "Aula" }]]);
  const g = createGuide({ path: [1, 2, 3], nodes: L, pxPerMeter: 10, stepLengthM: 1 });
  for (let i = 0; i < 9; i++) g.step(90);                   // a 1 m dall'incrocio, guardando a Est
  // giri il telefono a destra (verso Sud) PRIMA dei passi di conferma
  let u = g.update(180);
  assert.strictEqual(u.hint, "Prosegui dritto");            // non più "Gira a sinistra"
  assert.ok(Math.abs(u.arrowDeg) <= 10);                    // dritto davanti (verso l'Aula)
  assert.strictEqual(u.nextName, "Aula");
  // rotazione lenta da Est a Sud, 5° alla volta: la scritta non torna indietro e la freccia
  // (direzione assoluta) cambia corridoio UNA sola volta
  const g2 = createGuide({ path: [1, 2, 3], nodes: L, pxPerMeter: 10, stepLengthM: 1 });
  for (let i = 0; i < 7; i++) g2.step(90);                  // a 3 m: zona d'avviso
  let switches = 0, prev = null;
  for (let h = 90; h <= 180; h += 5) {
    const w = Math.round((h + g2.update(h).arrowDeg + 360) % 360);   // dove punta la freccia nel mondo
    const side = Math.abs(w - 180) < Math.abs(w - 90) ? "Sud" : "Est";
    if (prev && side !== prev) switches++;
    prev = side;
  }
  assert.strictEqual(switches, 1);
  // tremolio intorno a metà rotazione (45° ± 6°): nessun cambio avanti e indietro
  switches = 0; prev = null;
  for (const h of [135, 129, 141, 130, 140, 131, 139]) {
    const w = Math.round((h + g2.update(h).arrowDeg + 360) % 360);
    const side = Math.abs(w - 180) < Math.abs(w - 90) ? "Sud" : "Est";
    if (prev && side !== prev) switches++;
    prev = side;
  }
  assert.strictEqual(switches, 0);
}

// ── Scritte stabili vicino alle soglie ──
{
  const g = make();
  const hint = (h) => g.update(h).hint;      // corridoio verso Est: guardando a 90-x la freccia è a +x
  assert.strictEqual(hint(90 - 15), "Prosegui dritto");
  assert.strictEqual(hint(90 - 24), "Prosegui dritto");          // 24° ma vicino alla soglia (20): resta
  assert.strictEqual(hint(90 - 35), "Leggermente a destra");
  assert.strictEqual(hint(90 - 16), "Leggermente a destra");     // 16°: vicino alla soglia, resta
  assert.strictEqual(hint(90 - 5), "Prosegui dritto");
}

// ── Contapassi ──
{
  const { createStepDetector } = require("../static/js/guidance.js");
  // 60 campioni al secondo; f(t) restituisce [x, y, z] in m/s². Telefono in piano: gravità su z.
  const run = (f, seconds = 20) => {
    const d = createStepDetector(); let n = 0, seed = 1;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 2;
    for (let i = 0; i < seconds * 60; i++) {
      const t = i * 1000 / 60, s = t / 1000;
      const [x, y, z] = f(s, rnd);
      n += d.push(x, y, z, t);
    }
    return n;
  };
  const near = (a, b) => Math.abs(a - b) <= 2;
  const walk = (sps, amp, noise) => (s, r) =>
    [noise * r(), noise * r(), 9.8 + amp * Math.sin(2 * Math.PI * sps * s) + noise * r()];

  assert.ok(near(run(walk(1.8, 1.8, 0.3)), 36), "camminata normale: 1,8 passi/s per 20 s");
  assert.ok(near(run(walk(1.8, 4, 0.5)), 36), "passo deciso: niente passi doppi");
  assert.ok(near(run(walk(1.5, 1.5, 0.2)), 30), "passo lento e leggero");
  // telefono in verticale (gravità su y): conta lo stesso, è la direzione della gravità che conta
  assert.ok(near(run((s, r) => [0.3 * r(), 9.8 + 1.8 * Math.sin(2 * Math.PI * 1.8 * s), 0.3 * r()]), 36));

  assert.strictEqual(run(walk(1.8, 0, 0.3)), 0, "fermo: il rumore non conta");
  // braccio che va avanti e indietro (accelerazione orizzontale forte): nessun passo
  assert.strictEqual(run((s, r) => [5 * Math.sin(2 * Math.PI * 1.5 * s), 0.3 * r(), 9.8 + 0.3 * r()]), 0);
  // telefono che ruota avanti e indietro di ±40° (polso): nessun passo
  assert.strictEqual(run((s) => { const a = 0.7 * Math.sin(2 * Math.PI * 1.2 * s);
    return [0, 9.8 * Math.sin(a), 9.8 * Math.cos(a)]; }), 0);
  // due scossoni isolati: nessun passo (manca il ritmo)
  assert.strictEqual(run((s, r) => [0, 0, 9.8 + ((s > 3 && s < 3.1) || (s > 9 && s < 9.1) ? 6 : 0) + 0.2 * r()]), 0);
}

console.log("guidance.js: tutti i test OK");
