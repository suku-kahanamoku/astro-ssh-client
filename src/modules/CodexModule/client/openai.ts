import { api, element, showError } from "../../CoreModule/client/api";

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

  const connected = () => {
    panel.hidden = true;
    finish("");
    if (location.hash === "#openai")
      history.replaceState(null, "", location.pathname + location.search);
  };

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
      if (state === "connected") return connected();
      finish("Přihlášení nebylo potvrzeno. Zkus to znovu.");
    } catch (e) {
      finish("");
      showError("openai-error", e);
    }
  }

  start.addEventListener("click", async () => {
    panel.hidden = false;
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
  const restore = async () => {
    try {
      const { state } = await api<{ state: string }>("openai/status", {});
      if (start.disabled) return;
      if (state === "connected") return connected();
      panel.hidden = false;
      if (state === "waiting" || state === "signedOut") connect();
      else message.textContent = "Přihlášení nebylo potvrzeno. Spusť ho znovu.";
    } catch (error) {
      panel.hidden = false;
      finish("");
      showError("openai-error", error);
    }
  };
  window.addEventListener("hashchange", () => {
    if (location.hash === "#openai") void restore();
  });
  void restore();
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) {
      panel.hidden = true;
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
