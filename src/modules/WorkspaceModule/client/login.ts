import { element, showError } from "./api";

async function authenticate(body: Record<string, string>) {
  showError("error");
  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Přihlášení se nezdařilo.");
    const next = new URLSearchParams(location.search).get("next") ?? "";
    if (result.connect) {
      sessionStorage.setItem("connect-chatgpt", "yes");
      location.replace("/ai#openai");
      return;
    }
    location.replace(
      /^\/(?:$|(?:ai|projects)(?:[/?]|$))/.test(next) && !next.includes("\\")
        ? next
        : "/ai",
    );
  } catch (e) {
    showError("error", e);
  }
}

const form = element<HTMLFormElement>("password-login");
let pendingLink: { clientId: string; credential: string } | undefined;
form?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = form.querySelector("button")!;
  button.disabled = true;
  const data = new FormData(form);
  await authenticate({
    ...(pendingLink
      ? { method: "link", ...pendingLink }
      : { method: "password" }),
    username: String(data.get("username")),
    password: String(data.get("password")),
  });
  button.disabled = false;
});

type Google = {
  accounts: {
    id: {
      initialize(settings: {
        client_id: string;
        nonce: string;
        callback: (response: { credential: string }) => void;
      }): void;
      renderButton(
        target: HTMLElement,
        options: Record<string, string | number>,
      ): void;
    };
  };
};
const slot = element("google");
const setup = element<HTMLFormElement>("setup");
function googleButton(clientId: string) {
  showError("error");
  if (
    !/^\d{3,32}-[a-z0-9]{5,128}\.apps\.googleusercontent\.com$/.test(clientId)
  ) {
    showError(
      "error",
      new Error("Zadej veřejné Client ID webové aplikace Google."),
    );
    return;
  }
  const script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.onerror = () =>
    showError(
      "error",
      new Error("Google se nepodařilo načíst. Obnov stránku."),
    );
  script.onload = () => {
    const sdk = (window as Window & { google?: Google }).google;
    if (!sdk) {
      showError("error", new Error("Obnov stránku a přihlas se znovu."));
      return;
    }
    const { id } = sdk.accounts;
    id.initialize({
      client_id: clientId,
      nonce: slot.dataset.nonce!,
      callback: ({ credential }) => {
        if (slot.dataset.link === "confirm") {
          pendingLink = { clientId, credential };
          slot.hidden = true;
          element("login-divider").hidden = true;
          element("confirm-link").hidden = false;
          element("cancel-link").hidden = false;
          showError("error");
          form.querySelector("button")!.textContent = "Propojit a přihlásit se";
          form.querySelector("input")!.focus();
          return;
        }
        void authenticate({
          method: slot.dataset.link === "yes" ? "link" : "google",
          clientId,
          credential,
        });
      },
    });
    id.renderButton(slot, {
      type: "standard",
      theme: "outline",
      size: "large",
      locale: "cs",
      width: Math.min(slot.clientWidth, 360),
    });
  };
  document.head.append(script);
}
if (slot?.dataset.client) googleButton(slot.dataset.client);
setup?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const clientId = element<HTMLInputElement>("client").value.trim();
  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ method: "configure", clientId }),
    });
    if (!response.ok) throw new Error((await response.json()).error);
    location.reload();
  } catch (error) {
    showError("error", error);
  }
});
