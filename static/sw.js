// Service worker: strategia "network-first" con fallback alla cache,
// così home e guida restano usabili offline dopo la prima visita.
const CACHE = "pathos-v24";
const SHELL = [
  "/", "/guida",
  "/static/css/theme.css", "/static/css/home.css", "/static/css/guida.css",
  "/static/vendor/html5-qrcode.min.js",
  "/static/js/ui.js", "/static/js/pwa.js", "/static/js/routing.js", "/static/js/particles.js", "/static/js/guidance.js",
  "/static/js/sensors.js", "/static/js/home.js", "/static/js/guida.js",
  "/static/img/icon-192.png", "/static/manifest.json",
];
// MAI in cache: login, area admin e API admin (dati privati / sessione).
const NEVER_CACHE = ["/api/admin", "/api/auth", "/admin", "/login"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== "GET" || url.origin !== location.origin) return;          // solo GET same-origin
  if (NEVER_CACHE.some((p) => url.pathname.startsWith(p))) return;             // lascia passare
  // Offline, /guida?from=1&to=6 ha lo stesso HTML di /guida (i parametri li legge il JS): per le
  // pagine si ignora la query. Per le API NO: /api/search?q=aula e ?q=lab sono risposte diverse.
  const matchOptions = req.mode === "navigate" ? { ignoreSearch: true } : undefined;
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })
      .catch(() => caches.match(req, matchOptions)));
});
