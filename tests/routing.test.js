// Esegui con:  node tests/routing.test.js
const assert = require("assert");
const { buildGraph, findPath } = require("../static/js/routing.js");

const nodes = [
  { id: 1, x: 0, y: 0 }, { id: 2, x: 100, y: 0 }, { id: 3, x: 200, y: 0 },
  { id: 4, x: 100, y: 100 }, { id: 5, x: 500, y: 500 },
];
const dist = (a, b) => Math.hypot(nodes[a - 1].x - nodes[b - 1].x, nodes[a - 1].y - nodes[b - 1].y);
const edge = (a, b, enabled = true) => ({ from_node: a, to_node: b, weight: dist(a, b) });

// percorso semplice e grafo non orientato
let g = buildGraph(nodes, [edge(1, 2), edge(2, 3)]);
assert.deepStrictEqual(findPath(g, 1, 3).path, [1, 2, 3]);
assert.deepStrictEqual(findPath(g, 3, 1).path, [3, 2, 1]);
assert.strictEqual(findPath(g, 1, 3).cost, 200);

// start == goal
assert.deepStrictEqual(findPath(g, 2, 2), { path: [2], cost: 0 });

// nodo non raggiungibile / inesistente
assert.strictEqual(findPath(g, 1, 5), null);
assert.strictEqual(findPath(g, 1, 99), null);

// sceglie il cammino più corto tra due alternative
g = buildGraph(nodes, [edge(1, 2), edge(2, 3), edge(1, 4), edge(4, 3)]);
assert.deepStrictEqual(findPath(g, 1, 3).path, [1, 2, 3]);

// peso custom MINORE della distanza: l'euristica resta ammissibile
g = buildGraph(nodes, [
  { from_node: 1, to_node: 2, weight: 100 }, { from_node: 2, to_node: 3, weight: 100 },
  { from_node: 1, to_node: 4, weight: 1 },   { from_node: 4, to_node: 3, weight: 1 },
]);
assert.deepStrictEqual(findPath(g, 1, 3).path, [1, 4, 3]);

// arco verso nodo assente viene ignorato senza errori
g = buildGraph(nodes, [edge(1, 2), { from_node: 2, to_node: 999, weight: 5 }]);
assert.deepStrictEqual(findPath(g, 1, 2).path, [1, 2]);

// opzione avoid: salta i nodi del tipo evitato, ma la destinazione può esserne uno
const typed = [{ id: 1, x: 0, y: 0, type: "entrance" }, { id: 2, x: 100, y: 0, type: "stairs" },
  { id: 3, x: 200, y: 0, type: "room" }, { id: 4, x: 100, y: 300, type: "corridor" }];
const ed = (a, b) => ({ from_node: a, to_node: b, weight: Math.hypot(typed[a - 1].x - typed[b - 1].x, typed[a - 1].y - typed[b - 1].y) });
g = buildGraph(typed, [ed(1, 2), ed(2, 3), ed(1, 4), ed(4, 3)]);
assert.deepStrictEqual(findPath(g, 1, 3).path, [1, 2, 3]);
assert.deepStrictEqual(findPath(g, 1, 3, { avoid: ["stairs"] }).path, [1, 4, 3]);
assert.deepStrictEqual(findPath(g, 1, 2, { avoid: ["stairs"] }).path, [1, 2]);          // destinazione = scale: ok
g = buildGraph(typed, [ed(1, 2), ed(2, 3)]);
assert.strictEqual(findPath(g, 1, 3, { avoid: ["stairs"] }), null);                     // nessuna alternativa

console.log("routing.js: tutti i test OK");
