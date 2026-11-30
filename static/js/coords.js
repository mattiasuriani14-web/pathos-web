// DB/canvas: origine in alto a sinistra, y verso il basso.
// Leaflet CRS.Simple: lat verso l'ALTO -> si inverte l'asse y. Solo QUI.
(function (root) {
  "use strict";
  const toLatLng = (x, y, floorHeight) => [floorHeight - y, x];
  const fromLatLng = (latlng, floorHeight) => ({ x: latlng.lng, y: floorHeight - latlng.lat });
  const api = { toLatLng, fromLatLng };
  root.PathOSCoords = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
