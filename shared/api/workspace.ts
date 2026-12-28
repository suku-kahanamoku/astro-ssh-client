export const timeouts = {
  request: 25_000,
  login: 15_000,
  codex: 18_000,
  git: 8_500,
  heartbeat: 12_000,
};
export const pageSize = { messages: 40, sessions: 50 };
export const workspacePath = "/api/workspace/";
export const sessionPath = (id: string, project: string, action = "") =>
  "sessions/" +
  encodeURIComponent(id) +
  (action ? "/" + action : "") +
  "?project=" +
  encodeURIComponent(project);
export const detailPath = (id: string, project: string, before?: string) =>
  sessionPath(id, project) +
  "&limit=" +
  pageSize.messages +
  (before ? "&before=" + encodeURIComponent(before) : "");
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

export type WorkspaceEvent =
  | { type: "sync" | "account" | "projects" }
  | { type: "session"; sessionId: string; status?: "idle" | "busy" }
  | { type: "queue" | "activity"; sessionId: string }
  | {
      type: "delta";
      sessionId: string;
      turnId: string;
      itemId: string;
      offset: number;
      text: string;
    };

export function parseEvent(raw: string): WorkspaceEvent {
  try {
    const event = JSON.parse(raw);
    if (["sync", "account", "projects"].includes(event.type)) return event;
    if (typeof event.sessionId === "string") {
      if (["session", "queue", "activity"].includes(event.type)) return event;
      if (
        event.type === "delta" &&
        typeof event.turnId === "string" &&
        typeof event.itemId === "string" &&
        typeof event.text === "string" &&
        Number.isSafeInteger(event.offset) &&
        event.offset >= 0
      )
        return event;
    }
  } catch {
    /* Older servers only signalled a refresh. */
  }
  return { type: "sync" };
}
