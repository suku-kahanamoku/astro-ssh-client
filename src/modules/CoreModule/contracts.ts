import { normalizedPrompt, promptError } from "../../../shared/business/prompt";
import type {
  Project,
  Session,
  SessionRow,
  Effort,
} from "../../../shared/workspace";
export type * from "../../../shared/workspace";
export class WorkspaceError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export interface Membership {
  project: Project;
  sessions: Session[];
  status: Record<string, { type: string }>;
}
export function discoverProjects(root: string, paths: string[]): Project[] {
  const projects: Project[] = [];
  for (const directory of new Set(paths)) {
    if (!directory.startsWith(root + "/")) continue;
    const relative = directory.slice(root.length + 1);
    const pieces = relative.split("/");
    if (
      pieces.length > 4 ||
      pieces.some(
        (p) =>
          !/^[\p{L}\p{N}_][\p{L}\p{N}_. -]*$/u.test(p) ||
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
      if (!validSession.test(session.id)) continue;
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
  const value = normalizedPrompt(raw);
  if (!value) throw new WorkspaceError(400, promptError);
  return value;
}

const validSession =
  /^(?:ses_[A-Za-z0-9_-]{1,120}|[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/;
export function assertSession(id: string) {
  if (!validSession.test(id))
    throw new WorkspaceError(404, "Relace nebyla nalezena.");
}

export const effortLabels = {
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra",
} satisfies Record<Effort, string>;
