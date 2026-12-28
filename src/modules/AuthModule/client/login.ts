import { timeouts } from "../../../../shared/api/workspace";
import { element, showError } from "../../CoreModule/client/api";

async function authenticate(body: Record<string, string>) {
  showError("error");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeouts.login);
  try {
    const response = await fetch("/api/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      redirect: "error",
      signal: controller.signal,
    });
    if (response.status === 409 && body.method === "google") {
      location.reload();
      return;
    }
    const result = await response.json();
    if (!response.ok)
      throw new Error(result.error || "Přihlášení se nezdařilo.");
    const next = new URLSearchParams(location.search).get("next") ?? "";
    if (result.connect) {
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
  } finally {
    clearTimeout(timer);
  }
}

const form = element<HTMLFormElement>("password-login");
form?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = form.querySelector("button")!;
  button.disabled = true;
  const data = new FormData(form);
  await authenticate({
    method: "password",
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
      callback: ({ credential }) =>
        void authenticate({
          method: "google",
          credential,
          nonce: slot.dataset.nonce!,
        }),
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
