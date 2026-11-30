// A* su grafo non orientato. Nessuna dipendenza dal DOM: testabile con Node.
(function (root) {
  "use strict";

  /** Costruisce il grafo da nodi/archi restituiti da /api/graph. */
  function buildGraph(nodes, edges) {
    const nodeMap = new Map(nodes.map((n) => [n.id, n]));
    const adj = new Map(nodes.map((n) => [n.id, []]));
    // Rapporto minimo peso/distanza: serve a rendere l'euristica AMMISSIBILE
    // anche se l'admin imposta pesi più bassi della distanza geometrica.
    let minRatio = 1;

    for (const e of edges) {
      const a = nodeMap.get(e.from_node);
      const b = nodeMap.get(e.to_node);
      if (!a || !b) continue; // arco verso un nodo non presente (altro piano / disabilitato)
      adj.get(a.id).push({ to: b.id, w: e.weight });
      adj.get(b.id).push({ to: a.id, w: e.weight });
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (d > 0) minRatio = Math.min(minRatio, e.weight / d);
    }
    return { nodes: nodeMap, adj, minRatio };
  }

  /** Min-heap binario minimale per la coda di priorità. */
  class MinHeap {
    constructor() { this.items = []; }
    get size() { return this.items.length; }
    push(item, priority) {
      const a = this.items;
      a.push({ item, priority });
      let i = a.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (a[p].priority <= a[i].priority) break;
        [a[p], a[i]] = [a[i], a[p]];
        i = p;
      }
    }
    pop() {
      const a = this.items;
      const top = a[0];
      const last = a.pop();
      if (a.length) {
        a[0] = last;
        let i = 0;
        for (;;) {
          const l = 2 * i + 1, r = l + 1;
          let m = i;
          if (l < a.length && a[l].priority < a[m].priority) m = l;
          if (r < a.length && a[r].priority < a[m].priority) m = r;
          if (m === i) break;
          [a[m], a[i]] = [a[i], a[m]];
          i = m;
        }
      }
      return top.item;
    }
  }

  /**
   * Cammino minimo da startId a goalId.
   * @param {{avoid?: string[]}} [options]  tipi di nodo da evitare (es. scale)
   * @returns {{path:number[], cost:number}|null}  null se non raggiungibile.
   */
  function findPath(graph, startId, goalId, options) {
    const { nodes, adj, minRatio } = graph;
    if (!nodes.has(startId) || !nodes.has(goalId)) return null;
    if (startId === goalId) return { path: [startId], cost: 0 };

    // options.avoid = tipi di nodo da non attraversare (es. ["stairs"] per "Evita scale").
    const avoid = new Set((options && options.avoid) || []);

    const goal = nodes.get(goalId);
    const h = (id) => {
      const n = nodes.get(id);
      return Math.hypot(n.x - goal.x, n.y - goal.y) * minRatio;
    };

    const g = new Map([[startId, 0]]);
    const cameFrom = new Map();
    const open = new MinHeap();
    open.push(startId, h(startId));
    const closed = new Set();

    while (open.size) {
      const current = open.pop();
      if (closed.has(current)) continue; // voce obsoleta nella heap
      if (current === goalId) {
        const path = [current];
        let c = current;
        while (cameFrom.has(c)) { c = cameFrom.get(c); path.push(c); }
        return { path: path.reverse(), cost: g.get(goalId) };
      }
      closed.add(current);

      for (const { to, w } of adj.get(current)) {
        if (closed.has(to)) continue;
        if (to !== goalId && avoid.has(nodes.get(to).type)) continue;   // la destinazione stessa non si scarta
        const tentative = g.get(current) + w;
        if (tentative < (g.get(to) ?? Infinity)) {
          g.set(to, tentative);
          cameFrom.set(to, current);
          open.push(to, tentative + h(to));
        }
      }
    }
    return null;
  }

  const api = { buildGraph, findPath };
  root.PathOSRouting = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
