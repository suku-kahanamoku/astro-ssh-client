export const root = "/home/workspace";
export class WorkspaceError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export interface Project {
  id: string;
  name: string;
  relative: string;
  directory: string;
}
export interface Session {
  id: string;
  title: string;
  directory: string;
  time?: { created?: number; updated?: number };
}
export interface SessionRow extends Session {
  projectId: string;
  projectName: string;
  status: "busy" | "retry" | "idle";
}
export interface Membership {
  project: Project;
  sessions: Session[];
  status: Record<string, { type: string }>;
}
export interface ChatMessage {
  info: {
    id: string;
    role: string;
    time?: { created?: number };
    modelID?: string;
    error?: unknown;
  };
  parts: Record<string, unknown>[];
}

export function discoverProjects(paths: string[]): Project[] {
  const projects: Project[] = [];
  for (const directory of new Set(paths)) {
    if (!directory.startsWith(root + "/")) continue;
    const relative = directory.slice(root.length + 1);
    const pieces = relative.split("/");
    if (
      pieces.length > 4 ||
      pieces.some(
        (p) =>
          !/^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(p) ||
          p === "node_modules" ||
          p === "vendor",
      )
    )
      continue;
    projects.push({
      id: Buffer.from(relative).toString("base64url"),
      name: pieces.at(-1)!,
      relative,
      directory,
    });
  }
  return projects.sort((a, b) => a.relative.localeCompare(b.relative));
}

export function groupSessions(groups: Membership[]): SessionRow[] {
  const rows = new Map<string, SessionRow>();
  for (const { project, sessions, status } of groups)
    for (const session of sessions) {
      if (!/^ses_[A-Za-z0-9_-]+$/.test(session.id)) continue;
      const existing = rows.get(session.id);
      const raw = status[session.id]?.type;
      const state = raw === "busy" || raw === "retry" ? raw : "idle";
      if (!existing || existing.status === "idle")
        rows.set(session.id, {
          ...session,
          projectId: project.id,
          projectName: project.relative,
          status: state,
        });
    }
  return [...rows.values()].sort(
    (a, b) => (b.time?.updated ?? 0) - (a.time?.updated ?? 0),
  );
}

export function validatePrompt(raw: unknown) {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 100_000)
    throw new WorkspaceError(400, "Zadej neprázdný prompt do 100 000 znaků.");
  return raw.trim();
}

export function assertSession(id: string) {
  if (!/^ses_[A-Za-z0-9_-]{1,120}$/.test(id))
    throw new WorkspaceError(404, "Relace nebyla nalezena.");
}
