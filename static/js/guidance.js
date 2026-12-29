// "Cervello" della guida a frecce. Nessun DOM, nessun sensore: solo calcoli.
// Riceve passi e orientamento del telefono, restituisce freccia, distanza e suggerimento.
(function (root) {
  "use strict";

  // Porta un angolo nell'intervallo (-180, 180]. Es.: 270 -> -90, -180 -> 180.
  function normalize(deg) {
    const d = (((deg % 360) + 360) % 360);
    return d > 180 ? d - 360 : d;
  }

  // Suggerimento testuale da angolo relativo (positivo = bersaglio a destra).
  function hintFor(rel) {
    const a = Math.abs(rel);
    if (a <= 20) return "Prosegui dritto";
    if (a <= 60) return rel > 0 ? "Leggermente a destra" : "Leggermente a sinistra";
    if (a <= 135) return rel > 0 ? "Gira a destra" : "Gira a sinistra";
    return "Girati: stai andando nella direzione opposta";
  }

  /**
   * @param {object} opts
   * @param {number[]} opts.path        id dei nodi, dal primo all'ultimo (output dell'A*)
   * @param {Map<number,{x:number,y:number,name?:string}>} opts.nodes
   * @param {number} opts.pxPerMeter    scala della planimetria
   * @param {number} [opts.northOffsetDeg=0]  di quanti gradi (in senso orario) la "cima"
   *        dell'immagine è ruotata rispetto al Nord. 0 = l'alto della mappa è il Nord.
   * @param {number} [opts.stepLengthM=0.7]   lunghezza del passo
   * @param {number} [opts.arrivalM=1.5]      entro questa distanza dalla DESTINAZIONE si è arrivati
   * @param {number} [opts.turnZoneM=3]       zona degli incroci: entrati in questa zona (metri prima del
   *        nodo, lungo il percorso) la freccia passa già alla direzione successiva. Il percorso è un
   *        flusso: non serve toccare il centro esatto dell'incrocio.
   * @param {number} [opts.snapM=6]          riallineamento alle svolte: se la bussola mostra che hai GIÀ
   *        girato e l'incrocio è entro questa distanza, la posizione salta all'incrocio.
   * @param {number} [opts.maxOffAngleDeg=80] con la bussola, un passo conta solo se il telefono punta
   *        entro questo scarto dalla direzione "avanti" (verso il bersaglio) o "indietro"
   *        (verso il nodo precedente). Tollera il rumore della bussola.
   * @param {"percorso"|"particelle"} [opts.positioning="percorso"]  come si stima la posizione:
   *        "percorso" = metodo originale (un numero lungo il percorso, riallineato alle svolte);
   *        "particelle" = filtro a particelle su tutti i corridoi del piano (particles.js).
   * @param {{ax:number,ay:number,bx:number,by:number}[]} [opts.segments]  corridoi del piano,
   *        necessari con "particelle" (PathOSParticles.segmentsFromGraph).
   * @param {number} [opts.seed]  seme del filtro a particelle (per prove ripetibili)
   */
  function createGuide(opts) {
    const { path, nodes } = opts;
    const pxPerMeter = opts.pxPerMeter;
    const northOffset = opts.northOffsetDeg || 0;
    let stepPx = (opts.stepLengthM || 0.7) * pxPerMeter;   // modificabile con setStepLengthM
    const arrivalPx = (opts.arrivalM || 1.5) * pxPerMeter;
    const turnPx = (opts.turnZoneM || 3) * pxPerMeter;
    const snapPx = (opts.snapM || 6) * pxPerMeter;
    const TURN_TOL = 55;          // gradi: "sto andando lungo questo corridoio"
    const maxOffAngle = opts.maxOffAngleDeg || 80;

    const at = (id) => nodes.get(id);

    // cum[k] = distanza (px) dalla partenza al nodo k del percorso.
    const cum = [0];
    for (let k = 1; k < path.length; k++) {
      cum.push(cum[k - 1] + Math.hypot(at(path[k]).x - at(path[k - 1]).x, at(path[k]).y - at(path[k - 1]).y));
    }
    const total = cum[cum.length - 1];

    // La posizione è UN numero: s = pixel percorsi lungo il percorso (0 = partenza).
    // Avanti aumenta s, indietro lo diminuisce; la posizione sulla mappa se ne ricava.
    let s = 0;

    // ── Filtro a particelle (positioning "particelle" o "misto") ──
    // "particelle": la posizione vera la stima il filtro su tutti i corridoi; s diventa la sua
    // proiezione sul percorso, così frecce e avvisi alle svolte restano quelli di sempre.
    // "misto": la posizione lungo il percorso la decide il metodo di sempre; il filtro lavora in
    // sottofondo solo per accorgersi se sei uscito dal percorso (strada sbagliata).
    const mixed = opts.positioning === "misto";
    const PF = root.PathOSParticles || (typeof require === "function" ? require("./particles.js") : null);
    const pf = (opts.positioning === "particelle" || mixed) && PF && opts.segments && opts.segments.length
      ? PF.createParticleFilter({
          segments: opts.segments, pxPerMeter, northOffsetDeg: northOffset,
          stepLengthM: opts.stepLengthM || 0.7, seed: opts.seed || 1,
          // chi segue la guida di solito è sul percorso: le ipotesi lontane pesano un po' meno
          prior: (x, y) => (project({ x, y }).d <= 2 * pxPerMeter ? 1 : 0.6),
        })
      : null;
    // startSpreadM: incertezza della partenza (0,3 m da un QR; di più se si riparte da una stima)
    if (pf) pf.reset(at(path[0]).x, at(path[0]).y, opts.startSpreadM || 0.3);
    const OFF_ROUTE_PX = 4 * pxPerMeter;   // oltre 4 m dal percorso...
    const PF_ARRIVAL_PX = 2 * pxPerMeter;  // arrivo "in linea d'aria" con il filtro
    let offSteps = 0;                      // ...per 3 passi di fila = fuori percorso
    // Punto del percorso più vicino a pt: distanza lungo il percorso (s) e distanza dal percorso (d).
    function project(pt) {
      let best = { s: 0, d: Infinity };
      for (let k = 1; k < path.length; k++) {
        const a = at(path[k - 1]), b = at(path[k]);
        const n = PF.nearestOnSegment(pt.x, pt.y, { ax: a.x, ay: a.y, bx: b.x, by: b.y });
        if (n.d < best.d) best = { s: cum[k - 1] + n.t * (cum[k] - cum[k - 1]), d: n.d };
      }
      return best;
    }
    // Nodo del piano più vicino alla stima (per ricalcolare il percorso se si esce).
    function nearestNodeId(pt) {
      let id = null, bd = Infinity;
      for (const [k, n] of nodes) { const d = Math.hypot(n.x - pt.x, n.y - pt.y); if (d < bd) { bd = d; id = k; } }
      return id;
    }


    // Punto della mappa corrispondente a "d pixel dalla partenza".
    function posAt(d) {
      for (let k = 1; k < path.length; k++) {
        if (d <= cum[k] || k === path.length - 1) {
          const a = at(path[k - 1]), b = at(path[k]);
          const len = cum[k] - cum[k - 1];
          const f = len === 0 ? 0 : Math.min(1, Math.max(0, (d - cum[k - 1]) / len));
          return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
        }
      }
      return { x: at(path[0]).x, y: at(path[0]).y };   // percorso di un solo nodo
    }

    const isArrived = () => s >= total - arrivalPx;

    // Svolte del percorso: nodi intermedi dove la direzione cambia di più di 45°.
    const dirOf = (a, b) => (Math.atan2(b.x - a.x, -(b.y - a.y)) * 180) / Math.PI;
    const dirIn = [], dirOut = [], turnDeg = [];
    for (let k = 1; k < path.length - 1; k++) {
      dirIn[k] = dirOf(at(path[k - 1]), at(path[k]));
      dirOut[k] = dirOf(at(path[k]), at(path[k + 1]));
      turnDeg[k] = normalize(dirOut[k] - dirIn[k]);
    }
    const isTurn = (k) => k > 0 && k < path.length - 1 && Math.abs(turnDeg[k]) > 45;
    // Prossima svolta davanti a noi (o quella su cui siamo fermi).
    function nextCorner() {
      for (let k = 1; k < path.length - 1; k++) if (isTurn(k) && cum[k] >= s - 1e-6) return k;
      return -1;
    }
    let holdAt = -1, holdSteps = 0;
    let lastBand = null;
    function stableHint(rel) {
      const EDGES = [20, 60, 135];
      const a = Math.abs(rel);
      let b = a <= 20 ? 0 : a <= 60 ? 1 : a <= 135 ? 2 : 3;
      if (lastBand != null && Math.abs(b - lastBand) === 1 && Math.abs(a - EDGES[Math.min(b, lastBand)]) < 8) b = lastBand;
      lastBand = b;
      return hintFor((rel >= 0 ? 1 : -1) * [0, 40, 100, 180][b]);   // stesso testo di hintFor
    }   // fermi a un incrocio mentre si cammina ancora dritto
    let turnVotes = 0;                // passi di fila già nella direzione del corridoio successivo

    // Prossimo nodo da raggiungere: il primo che è ancora fuori dalla sua zona
    // (zona dell'incrocio per i nodi intermedi, raggio di arrivo per la destinazione).
    function targetIndex() {
      const last = path.length - 1;
      for (let k = 1; k < last; k++) {
        if (isTurn(k) ? cum[k] - s > arrivalPx : cum[k] - s > turnPx) return k;
      }
      return last;
    }
    // Nodo successivo "fisico" (quello verso cui va il tratto di corridoio in cui ci si trova).
    function segmentEndIndex() {
      for (let k = 1; k < path.length; k++) if (cum[k] > s + 1e-9) return k;
      return path.length - 1;
    }
    // Ultimo nodo superato (quello "dietro di noi").
    function previousIndex() {
      let j = 0;
      for (let k = 0; k < path.length; k++) if (cum[k] < s - 1e-9) j = k;
      return j;
    }

    // Direzione sull'immagine: 0 = verso l'alto, 90 = verso destra (l'asse y dei pixel
    // cresce verso il basso, per questo il segno meno).
    const bearing = (from, to) => (Math.atan2(to.x - from.x, -(to.y - from.y)) * 180) / Math.PI;
    // Angolo rispetto a dove guarda il telefono (positivo = a destra).
    // headingDeg null = bussola spenta: si usa l'alto della mappa come "avanti".
    const relTo = (b, headingDeg) =>
      headingDeg == null ? normalize(b) : normalize(b + northOffset - headingDeg);

    /**
     * Un passo. Senza bussola (headingDeg null/undefined) conta sempre in avanti.
     * Con la bussola: verso il bersaglio -> AVANTI; verso il nodo precedente -> INDIETRO
     * (la distanza risale); di lato -> ignorato. Restituisce true se la posizione è cambiata.
     */
    function step(headingDeg) {
      if (isArrived()) return false;

      // ── Filtro a particelle: con la bussola è lui a decidere dove sei ──
      if (pf && headingDeg != null && mixed) {
        // Il filtro guarda solo se sei ancora sul percorso; la posizione segue il metodo di sempre.
        offSteps = project(pf.step(headingDeg)).d > OFF_ROUTE_PX ? offSteps + 1 : 0;
      } else if (pf && headingDeg != null) {
        const e = pf.step(headingDeg);
        const pr = project(e);
        offSteps = pr.d > OFF_ROUTE_PX ? offSteps + 1 : 0;
        s = Math.min(total, Math.max(0, pr.s));
        // Le porte sono spesso a un passo dal corridoio, dentro la sua larghezza: lì la mappa non
        // corregge nulla. Se la stima è vicina alla destinazione in linea d'aria, sei arrivato.
        const d = at(path[path.length - 1]);
        if (Math.hypot(e.x - d.x, e.y - d.y) <= PF_ARRIVAL_PX) s = total;
        return true;
      }

      // ── Riallineamento alle svolte: si gira solo dove c'è un incrocio ──
      if (headingDeg != null) {
        const c = nextCorner();
        if (c !== -1 && cum[c] - s <= snapPx) {
          const onIn = Math.abs(relTo(dirIn[c], headingDeg)) <= TURN_TOL;    // corridoio di adesso
          const onOut = Math.abs(relTo(dirOut[c], headingDeg)) <= TURN_TOL;  // corridoio dopo la svolta
          if (onOut && !onIn) {
            // Hai già girato (l'app era indietro, o hai tagliato l'angolo): dopo 2 passi di
            // conferma la posizione salta all'incrocio e prosegue nel corridoio nuovo.
            if (++turnVotes < 2) return false;
            turnVotes = 0; holdAt = -1; holdSteps = 0;
            s = Math.min(total, cum[c] + 2 * stepPx);
            return true;
          }
          turnVotes = 0;
          if (onIn && !onOut && s + stepPx > cum[c]) {
            // Vai ancora dritto ma l'app ti credeva già all'incrocio (era avanti):
            // la posizione resta all'incrocio finché non giri davvero.
            holdSteps = holdAt === c && s >= cum[c] - 1e-6 ? holdSteps + 1 : 0;
            holdAt = c;
            s = cum[c];
            return true;
          }
        } else {
          turnVotes = 0;
        }
      }
      holdAt = -1; holdSteps = 0;

      const pos = posAt(s);
      let direction = 1;
      if (headingDeg != null) {
        // Avanti = verso il prossimo nodo OPPURE lungo il tratto di corridoio in cui si è
        // (dentro la zona dell'incrocio si sta ancora camminando nel corridoio di prima).
        const fwd = (b) => Math.abs(relTo(b, headingDeg)) <= maxOffAngle;
        const seg = segmentEndIndex();
        if (fwd(bearing(pos, at(path[targetIndex()]))) ||
            fwd(bearing(at(path[seg - 1]), at(path[seg])))) {
          direction = 1;
        } else if (s > 0 && Math.abs(relTo(bearing(pos, at(path[previousIndex()])), headingDeg)) <= maxOffAngle) {
          direction = -1;
        } else {
          return false;
        }
      }
      s = Math.min(total, Math.max(0, s + direction * stepPx));
      return true;
    }

    // Riallineamento (QR): "sono esattamente su questo nodo". false se non è sul percorso.
    function setPositionToNode(nodeId) {
      const idx = path.indexOf(nodeId);
      if (idx === -1) return false;
      s = cum[idx];
      if (pf) { pf.reset(at(nodeId).x, at(nodeId).y, 0.3); offSteps = 0; }
      holdAt = -1; holdSteps = 0; turnVotes = 0;
      return true;
    }

    // Stai già girando verso il corridoio dopo la svolta c (direzione più vicina a quella nuova
    // che a quella vecchia): la freccia segue la direzione nuova, senza aspettare i passi di conferma.
    let turningAt = -1;   // svolta in cui la freccia sta già seguendo la direzione nuova
    function turningView(c, pos, headingDeg, relOld) {
      const relNew = relTo(dirOut[c], headingDeg);
      // isteresi: si "aggancia" quando la direzione nuova è più vicina, si sgancia solo se si
      // torna chiaramente indietro (20° di margine) -> niente freccia che salta a metà rotazione
      const closerToNew = Math.abs(relNew) < Math.abs(relOld);
      const clearlyOld = Math.abs(relNew) > Math.abs(relOld) + 20;
      if (turningAt === c ? clearlyOld : !closerToNew) { if (turningAt === c) turningAt = -1; return null; }
      turningAt = c;
      const next = at(path[c + 1]);
      return {
        arrived: false,
        arrowDeg: Math.round(relNew) || 0,
        distanceM: Math.hypot(next.x - pos.x, next.y - pos.y) / pxPerMeter,
        remainingM: (total - s) / pxPerMeter,
        hint: stableHint(relNew),
        nextName: next.name || null,
      };
    }

    // Stato da mostrare. headingDeg = dove guarda il telefono (0 = Nord); null = bussola spenta.
    function update(headingDeg) {
      if (isArrived()) {
        return { arrived: true, arrowDeg: 0, distanceM: 0, remainingM: 0, hint: "Sei arrivato!", nextName: null };
      }
      // Vicini a una svolta (3 m): prima si avvisa a parole con la freccia lungo il corridoio,
      // poi (entro 1,5 m) la freccia gira. La svolta vera la riconosce comunque la bussola.
      const c = nextCorner();
      // Avviso: tra 3 m e 1,5 m dall'incrocio. Più vicino (entro 1,5 m) la freccia gira davvero.
      if (headingDeg != null && c !== -1 && holdAt === -1 && cum[c] - s <= turnPx && cum[c] - s > arrivalPx) {
        const pos = posAt(s);
        const corner = at(path[c]);
        const rel = relTo(bearing(pos, corner), headingDeg);
        const turning = turningView(c, pos, headingDeg, rel);
        if (turning) return turning;
        return {
          arrived: false,
          arrowDeg: Math.round(rel) || 0,
          distanceM: Math.hypot(corner.x - pos.x, corner.y - pos.y) / pxPerMeter,
          remainingM: (total - s) / pxPerMeter,
          hint: Math.abs(rel) <= 45 ? "All'incrocio gira a " + (turnDeg[c] > 0 ? "destra" : "sinistra") : stableHint(rel),
          nextName: corner.name || null,
        };
      }
      // Fermi all'incrocio ma ancora in cammino dritto: la svolta è più avanti di quanto si pensava.
      if (holdAt !== -1 && holdSteps >= 2 && headingDeg != null) {
        const relStraight = relTo(dirIn[holdAt], headingDeg);
        const turning = turningView(holdAt, posAt(s), headingDeg, relStraight);
        if (turning) return turning;
        return {
          arrived: false,
          arrowDeg: Math.round(relStraight) || 0,
          distanceM: null,
          remainingM: (total - s) / pxPerMeter,
          hint: "Prosegui fino all'incrocio, poi gira a " + (turnDeg[holdAt] > 0 ? "destra" : "sinistra"),
          nextName: at(path[holdAt]).name || null,
        };
      }
      const pos = posAt(s);
      const t = at(path[targetIndex()]);
      const rel = relTo(bearing(pos, t), headingDeg);
      return {
        arrived: false,
        arrowDeg: Math.round(rel) || 0,          // "|| 0" evita il -0
        distanceM: Math.hypot(t.x - pos.x, t.y - pos.y) / pxPerMeter,
        remainingM: (total - s) / pxPerMeter,
        hint: headingDeg == null ? "Bussola non attiva" : stableHint(rel),
        nextName: t.name || null,
      };
    }

    // Cambia la lunghezza del passo (metri) senza ricreare la guida: la posizione resta.
    function setStepLengthM(m) { stepPx = m * pxPerMeter; if (pf) pf.setStepLengthM(m); }

    return {
      step, update, setPositionToNode, setStepLengthM,
      get state() {
        if (!pf) return { s, pos: posAt(s), arrived: isArrived(), method: "percorso" };
        const e = pf.estimate;
        return {
          s, pos: mixed ? posAt(s) : e, arrived: isArrived(), method: mixed ? "misto" : "particelle",
          spreadM: pf.spreadM,                                   // incertezza: quanto sono sparse le ipotesi
          offRouteNode: offSteps >= 3 ? nearestNodeId(e) : null, // fuori percorso: da qui si ricalcola
          pfPos: e,                                               // dove crede il filtro che tu sia
        };
      },
    };
  }

  /**
   * Filtro passa-basso per la bussola: toglie il "tremolio" senza ritardare troppo.
   * Fa la media sul cerchio (seno e coseno), quindi 359° e 1° danno 0° e non 180°.
   * tauMs = costante di tempo: più alta = più stabile ma più lenta a seguire le svolte.
   */
  function createHeadingFilter(opts) {
    const tau = (opts && opts.tauMs) || 250;
    let x = null, y = null, last = null;
    return {
      push(deg, nowMs) {
        const r = (deg * Math.PI) / 180;
        const cx = Math.cos(r), cy = Math.sin(r);
        if (x === null) {
          x = cx; y = cy;                                   // primo campione: passa così com'è
        } else {
          const dt = last == null || nowMs == null ? tau : Math.min(1000, Math.max(0, nowMs - last));
          const a = 1 - Math.exp(-dt / tau);                // peso del nuovo campione (dipende dal tempo)
          x += a * (cx - x);
          y += a * (cy - y);
        }
        if (nowMs != null) last = nowMs;
        return (((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
      },
      reset() { x = y = last = null; },
    };
  }

  /**
   * Contapassi dall'accelerometro (valori x, y, z con la gravità, in m/s²).
   *  1) Solo il movimento VERTICALE: la gravità si stima lentamente (~1 s) e si misura
   *     l'accelerazione lungo la sua direzione. Camminando il corpo rimbalza su e giù;
   *     muovere il braccio o ruotare il telefono non produce questi rimbalzi.
   *  2) Picco con isteresi: un passo è un picco sopra "high"; il successivo vale solo dopo che
   *     il segnale è sceso sotto "low", e almeno minIntervalMs dopo (max ~3,5 passi al secondo).
   *  3) Ritmo: i picchi diventano passi solo se arrivano in sequenza regolare (almeno
   *     "confirmSteps" di fila, intervalli tra minIntervalMs e maxIntervalMs e simili tra loro).
   *     Confermata la sequenza, si contano anche i picchi in attesa: nessun passo perso.
   * push(x, y, z, tempo in ms) restituisce quanti passi NUOVI sono stati confermati (0, 1, 2...).
   */
  function createStepDetector(opts = {}) {
    const high = opts.highThreshold ?? 1.2;        // m/s² verso l'alto per contare un picco
    const low = opts.lowThreshold ?? 0.2;
    const minMs = opts.minIntervalMs ?? 300;
    const maxMs = opts.maxIntervalMs ?? 1500;
    const confirm = opts.confirmSteps ?? 3;
    const tauG = opts.gravityTauMs ?? 1000;         // stima lenta della gravità
    const tauS = opts.smoothTauMs ?? 40;            // leggero filtro contro i picchi di rumore
    let g = null, v = 0, lastT = null, armed = true;
    let lastPeak = -Infinity, lastGap = null, streak = 0, walking = false;

    return {
      push(x, y, z, t) {
        if (g == null) { g = [x, y, z]; lastT = t; return 0; }
        const dt = Math.max(0, t - lastT);
        lastT = t;
        const kg = 1 - Math.exp(-dt / tauG);
        g = [g[0] + kg * (x - g[0]), g[1] + kg * (y - g[1]), g[2] + kg * (z - g[2])];
        const gn = Math.hypot(g[0], g[1], g[2]) || 1;
        // accelerazione senza gravità, proiettata sulla verticale
        const vert = ((x - g[0]) * g[0] + (y - g[1]) * g[1] + (z - g[2]) * g[2]) / gn;
        v += (1 - Math.exp(-dt / tauS)) * (vert - v);

        if (!armed) { if (v < low) armed = true; return 0; }
        if (v <= high || t - lastPeak < minMs) return 0;

        // nuovo picco: fa parte del ritmo?
        armed = false;
        const gap = t - lastPeak;
        lastPeak = t;
        const regular = gap <= maxMs && (lastGap == null || (gap > lastGap * 0.5 && gap < lastGap * 2));
        lastGap = gap <= maxMs ? gap : null;
        if (!regular) { streak = 1; walking = false; return 0; }   // ricomincia la sequenza
        streak++;
        if (walking) return 1;
        if (streak >= confirm) { walking = true; return streak; }   // conferma: conta anche quelli in attesa
        return 0;
      },
    };
  }

  const api = { createGuide, createHeadingFilter, createStepDetector, normalize, hintFor };
  root.PathOSGuidance = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
