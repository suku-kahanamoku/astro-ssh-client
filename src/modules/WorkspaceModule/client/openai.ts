import { api, element, showError } from "./api";

export function mountOpenAI() {
  const panel = document.getElementById("openai");
  if (!panel) return;
  const start = element<HTMLButtonElement>("openai-start");
  const grant = element("openai-grant");
  const code = element("openai-code");
  const message = element("openai-status");
  let timer: number | undefined;

  function finish(text: string) {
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
      if (state === "waiting") {
        timer = window.setTimeout(() => void check(id), 3000);
        return;
      }
      if (state === "connected") {
        finish(
          "OpenCode je přihlášený. Vrať se k relaci a pošli zprávu znovu.",
        );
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
  if (sessionStorage.getItem("connect-chatgpt") === "yes") {
    sessionStorage.removeItem("connect-chatgpt");
    start.click();
    panel.scrollIntoView();
  }
  window.addEventListener(
    "pagehide",
    () => {
      if (timer !== undefined) clearTimeout(timer);
      code.textContent = "";
      grant.hidden = true;
    },
    { once: true },
  );
}
