// Esegui con:  node tests/coords.test.js
const assert = require("assert");
const { toLatLng, fromLatLng } = require("../static/js/coords.js");

// y del DB cresce verso il basso, lat di Leaflet verso l'alto
assert.deepStrictEqual(toLatLng(100, 0, 600), [600, 100]);   // bordo alto  -> lat massima
assert.deepStrictEqual(toLatLng(100, 600, 600), [0, 100]);   // bordo basso -> lat 0
// andata e ritorno
const p = fromLatLng({ lat: toLatLng(123, 456, 600)[0], lng: 123 }, 600);
assert.deepStrictEqual(p, { x: 123, y: 456 });
console.log("coords.js: OK");
