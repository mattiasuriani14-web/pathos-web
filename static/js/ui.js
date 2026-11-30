// Utility UI condivise tra le viste.
(function () {
  "use strict";

  // Toast sicuro: usa textContent, mai innerHTML.
  window.toast = function (message, isError) {
    const box = document.getElementById("toast-container");
    if (!box) return;
    const el = document.createElement("div");
    el.className = "toast" + (isError ? " error" : "");
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  };
})();
