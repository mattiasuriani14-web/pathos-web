if ("serviceWorker" in navigator) {
  // Funziona solo in HTTPS (o su localhost). Il file è servito dalla root per avere scope "/".
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => { /* ignora: l'app funziona comunque */ });
  });
}
