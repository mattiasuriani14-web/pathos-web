// Sensori del dispositivo. Tutto richiede HTTPS (tranne localhost) e,
// su iOS, un permesso richiesto DA UN GESTO UTENTE (click su un bottone).
(function (root) {
  "use strict";

  async function askPermission(EventClass) {
    if (typeof EventClass === "undefined") return false;
    if (typeof EventClass.requestPermission === "function") {   // iOS 13+
      return (await EventClass.requestPermission()) === "granted";
    }
    return true; // Android / desktop: nessun permesso esplicito
  }

  // ── Bussola: restituisce i gradi (0 = Nord) a ogni cambio ──
  let compassHandler = null;
  async function startCompass(onHeading) {
    if (!("DeviceOrientationEvent" in root)) throw new Error("Bussola non supportata");
    if (!(await askPermission(root.DeviceOrientationEvent))) throw new Error("Permesso negato");
    stopCompass();
    compassHandler = (e) => {
      let heading = null;
      if (typeof e.webkitCompassHeading === "number") heading = e.webkitCompassHeading; // iOS
      else if (e.absolute && e.alpha != null) heading = (360 - e.alpha) % 360;            // Android
      if (heading != null) onHeading(Math.round(heading));
    };
    root.addEventListener("deviceorientationabsolute", compassHandler);
    root.addEventListener("deviceorientation", compassHandler);
  }
  function stopCompass() {
    if (!compassHandler) return;
    root.removeEventListener("deviceorientationabsolute", compassHandler);
    root.removeEventListener("deviceorientation", compassHandler);
    compassHandler = null;
  }

  // ── Contapassi: rileva i picchi dell'accelerazione (soglia + intervallo minimo) ──
  let motionHandler = null;
  async function startSteps(onStep) {
    if (!("DeviceMotionEvent" in root)) throw new Error("Accelerometro non supportato");
    if (!(await askPermission(root.DeviceMotionEvent))) throw new Error("Permesso negato");
    stopSteps();
    const detector = root.PathOSGuidance.createStepDetector();   // logica in guidance.js (testata)
    let count = 0;
    motionHandler = (e) => {
      const a = e.accelerationIncludingGravity;
      if (!a) return;
      const n = detector.push(a.x || 0, a.y || 0, a.z || 0, performance.now());
      for (let i = 0; i < n; i++) onStep(++count);
    };
    root.addEventListener("devicemotion", motionHandler);
  }
  function stopSteps() {
    if (motionHandler) root.removeEventListener("devicemotion", motionHandler);
    motionHandler = null;
  }

  // ── Scanner QR (libreria html5-qrcode). Contenuto atteso: "pathos:node:<id>" (dove sei)
  //    oppure "pathos:dest:<id>" (dove vai). Il callback riceve (id, tipo). ──
  let scanner = null;
  async function startQr(elementId, onNodeId) {
    if (typeof root.Html5Qrcode === "undefined") throw new Error("Libreria QR non caricata");
    await stopQr();
    scanner = new root.Html5Qrcode(elementId);
    await scanner.start(
      { facingMode: "environment" },
      { fps: 10, qrbox: 220 },
      (text) => {
        const m = /^pathos:(node|dest):(\d+)$/.exec(text.trim());
        if (m) onNodeId(Number(m[2]), m[1]);
      });
  }
  async function stopQr() {
    if (!scanner) return;
    try { await scanner.stop(); scanner.clear(); } catch (_) { /* già fermo */ }
    scanner = null;
  }

  // ── Schermo sempre acceso (Screen Wake Lock API, richiede HTTPS) ──
  // Il browser lo rilascia da solo quando la scheda va in secondo piano: lo si richiede di nuovo.
  let wakeLock = null;
  let wantAwake = false;
  async function acquireWakeLock() {
    try {
      wakeLock = await root.navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => { wakeLock = null; });
      return true;
    } catch (_) { return false; }   // non supportato o negato (es. risparmio energetico)
  }
  async function keepAwake() {
    if (!root.navigator || !("wakeLock" in root.navigator)) return false;
    wantAwake = true;
    return wakeLock ? true : acquireWakeLock();
  }
  async function releaseAwake() {
    wantAwake = false;
    if (wakeLock) { try { await wakeLock.release(); } catch (_) { /* già rilasciato */ } }
    wakeLock = null;
  }
  root.document.addEventListener("visibilitychange", () => {
    if (wantAwake && !wakeLock && root.document.visibilityState === "visible") acquireWakeLock();
  });

  root.PathOSSensors = { startCompass, stopCompass, startSteps, stopSteps, startQr, stopQr, keepAwake, releaseAwake };
})(window);
