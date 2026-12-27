import {
  assertSession,
  groupSessions,
  validatePrompt,
  WorkspaceError,
  type ChatMessage,
  type Membership,
  type Project,
  type Session,
} from "../contracts";
import { fetchOpenCode, projects, requestOpenCode } from "./connection";
import { config } from "./config";

export type OpenCodeTransport = (
  path: string,
  directory?: string,
  method?: string,
  payload?: unknown,
) => Promise<unknown>;
const under = (path: string, base: string) =>
  typeof path === "string" &&
  (path === base || path.startsWith(base + "/")) &&
  !path
    .split("/")
    .slice(1)
    .some((part) => !part || part === "." || part === "..");

async function listAllSessions() {
  const found: Session[] = [];
  let cursor: string | undefined;
  for (;;) {
    const params = new URLSearchParams({ limit: "100", archived: "true" });
    if (cursor) params.set("cursor", cursor);
    const response = await fetchOpenCode(`/experimental/session?${params}`);
    if (!response.ok)
      throw new WorkspaceError(502, "Nelze načíst historii OpenCode.");
    const batch = (await response.json()) as Session[];
    found.push(...batch);
    const next = response.headers.get("x-next-cursor");
    if (!next || !batch.length) break;
    if (next === cursor || !/^\d+$/.test(next))
      throw new WorkspaceError(502, "Historie má neplatné stránkování.");
    cursor = next;
  }
  return found;
}

export function createWorkspace(
  oc: OpenCodeTransport,
  inventory: () => Promise<Project[]>,
  list: () => Promise<Session[]> = listAllSessions,
  root = config.root,
) {
  const historical: Project = {
    id: "workspace",
    name: "Workspace",
    relative: "Workspace",
    directory: root,
  };
  async function project(id: unknown, includeHistory = false) {
    if (includeHistory && id === historical.id) return historical;
    const p = (await inventory()).find((p) => p.id === id);
    if (!p) throw new WorkspaceError(404, "Projekt nebyl nalezen.");
    return p;
  }
  async function start(id: string, directory: string, text: string) {
    assertSession(id);
    await oc(`/session/${id}/prompt_async`, directory, "POST", {
      parts: [{ type: "text", text }],
    });
  }
  async function owned(id: string, projectId: unknown) {
    assertSession(id);
    const p = await project(projectId, true);
    const session = (await oc(`/session/${id}`, p.directory)) as Session;
    if (session.id !== id || !under(session.directory, p.directory))
      throw new WorkspaceError(404, "Relace nepatří do tohoto projektu.");
    return session;
  }
  async function statuses(directory: string) {
    return (await oc("/session/status", directory)) as Membership["status"];
  }
  return {
    inventory,
    project,
    async sessions() {
      const [all, history] = await Promise.all([inventory(), list()]);
      const longest = [...all].sort(
        (a, b) => b.directory.length - a.directory.length,
      );
      const directories = new Map<string, Session[]>();
      for (const s of history)
        if (under(s.directory, root)) {
          const rows = directories.get(s.directory) ?? [];
          rows.push(s);
          directories.set(s.directory, rows);
        }
      const groups: Membership[] = [];
      const entries = [...directories];
      for (let i = 0; i < entries.length; i += 12)
        groups.push(
          ...(await Promise.all(
            entries.slice(i, i + 12).map(async ([directory, sessions]) => ({
              project:
                longest.find((p) => under(directory, p.directory)) ??
                historical,
              sessions,
              status: await statuses(directory),
            })),
          )),
        );
      return groupSessions(groups);
    },
    async create(projectId: unknown, raw: unknown) {
      const text = validatePrompt(raw);
      const p = await project(projectId);
      const { id } = (await oc("/session", p.directory, "POST", {
        title: text.replace(/\s+/g, " ").slice(0, 96),
      })) as { id: string };
      try {
        await start(id, p.directory, text);
      } catch {
        return { id, projectId: p.id, unconfirmed: true };
      }
      return { id, projectId: p.id };
    },
    async detail(
      id: string,
      projectId: unknown,
      page?: { limit: number; before?: string },
    ) {
      const s = await owned(id, projectId);
      const history = page
        ? (async () => {
            const query = new URLSearchParams({ limit: String(page.limit) });
            if (page.before) query.set("before", page.before);
            const response = await fetchOpenCode(
              `/session/${id}/message?${query}`,
              s.directory,
            );
            if (!response.ok)
              throw new WorkspaceError(502, "Zprávy se nepodařilo načíst.");
            return {
              messages: (await response.json()) as ChatMessage[],
              nextCursor: response.headers.get("x-next-cursor"),
            };
          })()
        : oc(`/session/${id}/message`, s.directory).then((messages) => ({
            messages: messages as ChatMessage[],
            nextCursor: null,
          }));
      const [messages, status, permissions, questions, todos] =
        await Promise.all([
          history,
          statuses(s.directory),
          oc("/permission", s.directory),
          oc("/question", s.directory),
          oc(`/session/${id}/todo`, s.directory),
        ]);
      const belongs = (entry: { sessionID?: string }) => entry.sessionID === id;
      return {
        session: s,
        ...messages,
        status: status[id] ?? { type: "idle" },
        permissions: (permissions as { sessionID?: string }[]).filter(belongs),
        questions: (questions as { sessionID?: string }[]).filter(belongs),
        todos,
      };
    },
    async prompt(id: string, p: unknown, raw: unknown) {
      const text = validatePrompt(raw);
      const s = await owned(id, p);
      await start(id, s.directory, text);
    },
    async abort(id: string, p: unknown) {
      const s = await owned(id, p);
      await oc(`/session/${id}/abort`, s.directory, "POST");
    },
    async reply(
      id: string,
      p: unknown,
      kind: "permission" | "question",
      requestId: unknown,
      payload: unknown,
      reject = false,
    ) {
      const s = await owned(id, p);
      if (
        typeof requestId !== "string" ||
        !/^(per|que)_[A-Za-z0-9_-]{1,120}$/.test(requestId)
      )
        throw new WorkspaceError(404, "Požadavek už není aktivní.");
      const pending = (await oc(`/${kind}`, s.directory)) as {
        id: string;
        sessionID: string;
      }[];
      if (!pending.some((x) => x.id === requestId && x.sessionID === id))
        throw new WorkspaceError(404, "Požadavek už není aktivní.");
      await oc(
        `/${kind}/${requestId}/${reject ? "reject" : "reply"}`,
        s.directory,
        "POST",
        payload,
      );
    },
  };
}
export const workspace = createWorkspace(requestOpenCode, projects);
