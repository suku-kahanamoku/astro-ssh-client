import { normalizedPrompt, promptError } from "../../../shared/business/prompt";
import type { Status } from "../../../shared/workspace";
export type {
  Status,
  Project,
  Session,
  SessionRow,
  ChatMessage as Message,
  Permission,
  Question,
  Detail,
} from "../../../shared/workspace";
export interface Credentials {
  origin: string;
  username: string;
  password: string;
}
export const running = (status: Status) =>
  status === "busy" || status === "retry";
export const statusText = (status: Status) =>
  status === "busy" ? "Běží" : status === "retry" ? "Opakuje se" : "Neaktivní";

export function parseWorkspaceOrigin(raw: string, allowUsb: boolean) {
  const value = raw.trim();
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("Zadej úplnou adresu Workspace API.");
  }
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    value.includes("?") ||
    value.includes("#")
  )
    throw new Error(
      "Zadej pouze adresu serveru, bez cesty a přihlašovacích údajů.",
    );
  if (url.protocol === "https:") return url.origin;
  if (allowUsb && url.origin === "http://127.0.0.1:4321") return url.origin;
  throw new Error("Použij HTTPS nebo místní USB spojení na portu 4321.");
}
export function formSessionPayload(projectId: string, prompt: string) {
  if (!/^[A-Za-z0-9_-]{1,512}$/.test(projectId))
    throw new Error("Nejprve vyber projekt.");
  return { projectId, prompt: validatePrompt(prompt) };
}
export function validatePrompt(value: string) {
  const text = normalizedPrompt(value);
  if (!text) throw new Error(promptError);
  return text;
}
