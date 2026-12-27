export async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch("/api/workspace/" + path, {
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(25000),
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? {} : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.headers.get("X-Workspace-Login") === "required")
    location.replace(
      "/login?next=" + encodeURIComponent(location.pathname + location.search),
    );
  const value = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(value?.error || "Požadavek se nepodařilo dokončit.");
  if (value === null) throw new Error("Server vrátil neplatnou odpověď.");
  return value as T;
}
export const element = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text?: string,
  classes?: string,
): HTMLElementTagNameMap[K] {
  const out = document.createElement(tag);
  if (text !== undefined) out.textContent = text;
  if (classes) out.className = classes;
  return out;
}
export function showError(id: string, error?: unknown) {
  const item = element(id);
  if (!item) return;
  item.hidden = error === undefined;
  item.textContent =
    error === undefined
      ? ""
      : error instanceof Error
        ? error.message
        : "Spojení zkus obnovit.";
}
