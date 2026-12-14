(function () {
  "use strict";

  // Evita l'open redirect: si accettano solo percorsi interni ("/qualcosa").
  function safeNext() {
    const next = new URLSearchParams(location.search).get("next") || "/admin";
    return next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/admin";
  }

  if (new URLSearchParams(location.search).has("uscito")) window.toast("Sei uscito dall'area admin");

  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.submitter;
    if (btn) btn.disabled = true;
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          username: document.getElementById("username").value,
          password: document.getElementById("password").value,
        }),
      });
      if (res.ok) { location.href = safeNext(); return; }
      const data = await res.json().catch(() => ({}));
      window.toast(data.error || "Login non riuscito", true);
    } catch (err) {
      window.toast("Server non raggiungibile", true);
    } finally {
      if (btn) btn.disabled = false;
    }
  });
})();
