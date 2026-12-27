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
        finish("ChatGPT je připojený. Pošli zprávu znovu.");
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
    message.textContent = "Žádám OpenCode o jednorázový kód…";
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
  window.addEventListener("hashchange", () => {
    if (location.hash === "#openai") connect();
  });
  const requested =
    sessionStorage.getItem("connect-chatgpt") === "yes" ||
    location.hash === "#openai";
  sessionStorage.removeItem("connect-chatgpt");
  if (requested || panel.dataset.connect === "yes") connect();
  window.addEventListener("pageshow", (e) => {
    if (e.persisted && active) {
      finish("");
      connect();
    }
  });
  window.addEventListener("pagehide", () => {
    if (timer !== undefined) clearTimeout(timer);
    code.textContent = "";
    grant.hidden = true;
  });
}
