import { api, element, showError } from "./api";

export function mountOpenAI() {
  const panel = document.getElementById("openai");
  if (!panel) return;
  const start = element<HTMLButtonElement>("openai-start");
  const grant = element("openai-grant");
  const code = element("openai-code");
  const message = element("openai-status");
  let timer: number | undefined;
  let active: string | undefined;
  const cancel = element<HTMLButtonElement>("openai-cancel");
  cancel.addEventListener("click", async () => {
    cancel.disabled = true;
    try {
      await api("openai/cancel", {});
      finish("Přihlášení bylo zrušeno.");
    } catch (error) {
      showError("openai-error", error);
    } finally {
      cancel.disabled = false;
    }
  });

  function finish(text: string) {
    active = undefined;
    code.textContent = "";
    grant.hidden = true;
    message.textContent = text;
    start.disabled = false;
  }

  async function check(id: string) {
    try {
      const { state } = await api<{
        state: "waiting" | "connected" | "failed";
      }>("openai/status", { id });
      if (active !== id) return;
      if (state === "waiting") {
        timer = window.setTimeout(() => void check(id), 3000);
        return;
      }
      if (state === "connected") {
        finish("Codex je přihlášený přes ChatGPT. Můžeš poslat zprávu.");
        start.textContent = "Znovu přihlásit Codex";
        if (location.hash === "#openai")
          history.replaceState(null, "", location.pathname + location.search);
        return;
      }
      finish("Přihlášení nebylo potvrzeno. Zkus to znovu.");
    } catch (e) {
      finish("");
      showError("openai-error", e);
    }
  }

  start.addEventListener("click", async () => {
    start.disabled = true;
    showError("openai-error");
    message.textContent = "Žádám Codex o jednorázový kód…";
    try {
      const result = await api<{ id: string; code: string; url: string }>(
        "openai/start",
        {},
      );
      active = result.id;
      code.textContent = result.code;
      element<HTMLAnchorElement>("openai-link").href = result.url;
      grant.hidden = false;
      message.textContent = "Čekám na potvrzení přihlášení v ChatGPT…";
      await check(result.id);
    } catch (e) {
      finish("");
      showError("openai-error", e);
    }
  });
  function connect() {
    start.click();
    panel!.scrollIntoView({ block: "center" });
  }
  // The account may have been linked in another tab while the user was on OpenAI.
  // A bookmark or a restored page must never start a replacement login.
  async function restore() {
    try {
      const s = await api<{ state: string; plan?: string }>(
        "openai/status",
        {},
      );
      if (start.disabled) return;
      if (s.state === "connected") {
        message.textContent =
          "Codex · ChatGPT připojeno" + (s.plan ? " · " + s.plan : "");
        start.textContent = "Znovu přihlásit Codex";
        if (location.hash === "#openai")
          history.replaceState(null, "", location.pathname + location.search);
      } else if (s.state === "waiting" || s.state === "signedOut") connect();
      else message.textContent = "Přihlášení nebylo potvrzeno. Spusť ho znovu.";
    } catch (error) {
      showError("openai-error", error);
    }
  }
  window.addEventListener("hashchange", () => {
    if (location.hash === "#openai") void restore();
  });
  void restore();
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) {
      finish("");
      void restore();
    }
  });
  window.addEventListener("pagehide", () => {
    if (timer !== undefined) clearTimeout(timer);
    code.textContent = "";
    grant.hidden = true;
  });
}
