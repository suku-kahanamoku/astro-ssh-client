import {
  ApiError,
  timeouts,
  workspacePath,
} from "../../../../shared/api/workspace";
import { notifyError } from "../../UIModule/providers/notifications";
export async function api<T>(
  path: string,
  body?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const controller = new AbortController();
  const cancel = () => controller.abort(signal?.reason);
  if (signal?.aborted) cancel();
  else signal?.addEventListener("abort", cancel, { once: true });
  const timer = setTimeout(
    () =>
      controller.abort(
        new DOMException("Časový limit požadavku vypršel.", "TimeoutError"),
      ),
    timeouts.request,
  );
  try {
    const response = await fetch(workspacePath + path, {
      cache: "no-store",
      redirect: "error",
      signal: controller.signal,
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (response.headers.get("X-Workspace-Login") === "required")
      location.replace(
        "/login?next=" +
          encodeURIComponent(location.pathname + location.search),
      );
    const value = await response.json().catch(() => null);
    if (!response.ok)
      throw new ApiError(
        response.status,
        value?.error || "Požadavek se nepodařilo dokončit.",
      );
    if (value === null) throw new Error("Server vrátil neplatnou odpověď.");
    return value as T;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  }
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
  if (
    error !== undefined &&
    id !== "error" &&
    (item.hidden ||
      item.textContent !== (error instanceof Error ? error.message : ""))
  ) {
    notifyError(error, id);
  }
  item.hidden = error === undefined;
  item.textContent =
    error === undefined
      ? ""
      : error instanceof Error
        ? error.message
        : "Spojení zkus obnovit.";
}
