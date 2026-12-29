// Filtro a particelle: stima la posizione con centinaia di ipotesi ("particelle").
// A ogni passo ogni particella si muove come dicono passo e bussola, con un piccolo errore
// suo (passo un po' più lungo o più corto, bussola un po' storta). Quelle che andrebbero nel
// muro scivolano lungo il muro e perdono peso; poi si ricopiano le ipotesi in proporzione al
// peso. Così la mappa stessa corregge l'errore: dopo una curva restano solo le ipotesi
// compatibili con i corridoi veri. (Scivolare invece di morire evita di premiare chi fa passi
// corti: in un corridoio dritto con la bussola storta toccherebbero il muro per ultimi.)
// Nessun DOM, nessun sensore: solo calcoli (testabile con Node).
(function (root) {
  "use strict";

  // Generatore casuale con seme (mulberry32): le prove sono ripetibili.
  function makeRandom(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Distanza da un punto a un segmento, e il punto più vicino.
  function nearestOnSegment(px, py, s) {
    const dx = s.bx - s.ax, dy = s.by - s.ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - s.ax) * dx + (py - s.ay) * dy) / len2));
    const x = s.ax + dx * t, y = s.ay + dy * t;
    return { x, y, t, d: Math.hypot(px - x, py - y) };
  }

  /**
   * @param {object} opts
   * @param {{ax:number,ay:number,bx:number,by:number}[]} opts.segments  i corridoi del piano (archi del grafo)
   * @param {number} opts.pxPerMeter
   * @param {number} [opts.northOffsetDeg=0]  come in guidance.js
   * @param {number} [opts.stepLengthM=0.7]
   * @param {number} [opts.count=300]          quante particelle
   * @param {number} [opts.halfWidthM=1.5]     mezza larghezza di un corridoio: fuori da qui si è "nel muro"
   * @param {number} [opts.seed=1]
   * @param {(x:number,y:number)=>number} [opts.prior]  peso in più per posizione (es. 1 sul percorso,
   *        meno fuori): chi segue la guida di solito sta sul percorso
   */
  function createParticleFilter(opts) {
    const segs = opts.segments;
    const ppm = opts.pxPerMeter;
    const north = opts.northOffsetDeg || 0;
    const N = opts.count || 300;
    const half = (opts.halfWidthM || 1.5) * ppm;
    const rnd = makeRandom(opts.seed || 1);
    const prior = opts.prior || null;
    let stepPx = (opts.stepLengthM || 0.7) * ppm;

    // Rumore gaussiano (Box-Muller).
    const gauss = (sd) => {
      const u = 1 - rnd(), v = rnd();
      return sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    };

    // Indice a griglia: per ogni cella (4 m) i corridoi che le passano vicino. Così un controllo
    // guarda solo i corridoi vicini e non tutti quelli dell'edificio: stesso risultato, molto
    // più veloce negli edifici grandi.
    const CELL = 4 * ppm, grid = new Map();
    const key = (i, j) => i * 100003 + j;
    segs.forEach((s, k) => {
      const i0 = Math.floor((Math.min(s.ax, s.bx) - half) / CELL), i1 = Math.floor((Math.max(s.ax, s.bx) + half) / CELL);
      const j0 = Math.floor((Math.min(s.ay, s.by) - half) / CELL), j1 = Math.floor((Math.max(s.ay, s.by) + half) / CELL);
      for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
        const c = key(i, j);
        if (!grid.has(c)) grid.set(c, []);
        grid.get(c).push(s);
      }
    });
    // Un punto è percorribile se sta dentro un corridoio: entro mezza larghezza da un arco.
    function walkable(x, y) {
      const near = grid.get(key(Math.floor(x / CELL), Math.floor(y / CELL)));
      if (!near) return false;
      for (const s of near) if (nearestOnSegment(x, y, s).d <= half) return true;
      return false;
    }
    // Riporta un punto dentro il corridoio più vicino, appena dentro il muro (scivolamento).
    function inside(x, y) {
      let best = null;
      for (const s of segs) {
        const n = nearestOnSegment(x, y, s);
        if (!best || n.d < best.d) best = n;
      }
      if (!best || best.d <= half) return { x, y };
      const k = (half * 0.9) / best.d;
      return { x: best.x + (x - best.x) * k, y: best.y + (y - best.y) * k };
    }
    const WALL = 0.2;   // peso che resta a un'ipotesi che ha toccato il muro

    // Ogni particella: posizione (px), moltiplicatore del passo, errore della bussola (gradi).
    let P = [];
    let est = { x: 0, y: 0 }, spreadPx = 0, lost = false;

    function reset(x, y, spreadM) {
      const sp = (spreadM == null ? 0.5 : spreadM) * ppm;
      P = [];
      let tries = 0;
      while (P.length < N && tries < N * 50) {
        tries++;
        const px = x + gauss(sp), py = y + gauss(sp);
        if (sp > 0 && !walkable(px, py)) continue;
        P.push({ x: px, y: py, sc: 1 + gauss(0.12), b: gauss(8) });
      }
      while (P.length < N) P.push({ x, y, sc: 1 + gauss(0.12), b: gauss(8) });
      lost = false;
      estimate();
    }

    // Stima: la zona più affollata di particelle (non la media di tutte, che con due gruppi
    // in due corridoi diversi cadrebbe nel muro in mezzo).
    function estimate() {
      const cell = 2 * ppm, bins = new Map();
      for (const p of P) {
        const k = Math.floor(p.x / cell) + "," + Math.floor(p.y / cell);
        bins.set(k, (bins.get(k) || 0) + 1);
      }
      let bestK = null, bestN = -1;
      for (const [k, n] of bins) {
        // conta anche le celle vicine, così un gruppo a cavallo di due celle non si divide
        const [i, j] = k.split(",").map(Number);
        let tot = 0;
        for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) tot += bins.get((i + di) + "," + (j + dj)) || 0;
        if (tot > bestN) { bestN = tot; bestK = [i, j]; }
      }
      const cx = (bestK[0] + 0.5) * cell, cy = (bestK[1] + 0.5) * cell;
      let sx = 0, sy = 0, n = 0;
      for (const p of P) if (Math.hypot(p.x - cx, p.y - cy) <= 3 * ppm) { sx += p.x; sy += p.y; n++; }
      est = n ? { x: sx / n, y: sy / n } : { x: cx, y: cy };
      let s2 = 0;
      for (const p of P) s2 += (p.x - est.x) ** 2 + (p.y - est.y) ** 2;
      spreadPx = Math.sqrt(s2 / P.length);
      return est;
    }

    /** Un passo nella direzione headingDeg (bussola, 0 = Nord). Restituisce la stima. */
    function step(headingDeg) {
      const dir = headingDeg - north;              // direzione sulla mappa (0 = verso l'alto)
      const moved = [], w = [];
      let free = 0;
      for (const p of P) {
        const len = stepPx * p.sc * (1 + gauss(0.08));
        const a = ((dir + p.b + gauss(10)) * Math.PI) / 180;
        let nx = p.x + len * Math.sin(a), ny = p.y - len * Math.cos(a);
        let weight = 1;
        // resta in un corridoio passando da un corridoio? (controllo anche il punto di mezzo)
        if (!(walkable(nx, ny) && walkable((p.x + nx) / 2, (p.y + ny) / 2))) {
          const q = inside(nx, ny);
          nx = q.x; ny = q.y; weight = WALL;
        } else free++;
        moved.push({ x: nx, y: ny, sc: Math.max(0.6, Math.min(1.6, p.sc + gauss(0.01))), b: p.b + gauss(1) });
        w.push(prior ? weight * prior(nx, ny) : weight);
      }
      // Nessuna ipotesi compatibile (bussola disturbata, passo sbagliato): si segnala, e le
      // ipotesi restano appoggiate al muro finché i passi tornano sensati.
      lost = free === 0;
      // Ricampionamento sistematico: si tengono N ipotesi, copiate in proporzione al peso.
      let tot = 0;
      for (const x of w) tot += x;
      const next = [], stepW = tot / N;
      let u = rnd() * stepW, c = w[0], i = 0;
      for (let k = 0; k < N; k++) {
        while (u > c && i < N - 1) { i++; c += w[i]; }
        const q = moved[i];
        next.push({ x: q.x, y: q.y, sc: q.sc, b: q.b });
        u += stepW;
      }
      P = next;
      return estimate();
    }

    return {
      reset, step,
      setStepLengthM(m) { stepPx = m * ppm; },
      get estimate() { return { x: est.x, y: est.y }; },
      get spreadM() { return spreadPx / ppm; },          // quanto sono sparse le ipotesi
      get recovered() { return lost; },                  // true se all'ultimo passo tutte le ipotesi hanno toccato il muro
      get particles() { return P; },
    };
  }

  // Corridoi del piano dagli archi del grafo (solo archi con entrambi i nodi su questo piano).
  function segmentsFromGraph(nodes, edges) {
    const out = [];
    for (const e of edges) {
      const a = nodes.get(e.from_node), b = nodes.get(e.to_node);
      if (a && b) out.push({ ax: a.x, ay: a.y, bx: b.x, by: b.y });
    }
    return out;
  }

  const api = { createParticleFilter, segmentsFromGraph, nearestOnSegment };
  root.PathOSParticles = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
