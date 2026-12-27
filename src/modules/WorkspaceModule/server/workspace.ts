import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, normalize } from "node:path";

import {
  assertSession,
  groupSessions,
  validatePrompt,
  WorkspaceError,
  type ChatMessage,
  type Session,
  type Project,
  type Membership,
} from "../contracts";
import { codex, updates, type Fields } from "./codex";
import { stateDirectory } from "./access";
import { projects } from "./connection";
import { config } from "./config";

const under = (cwd: string, base: string) =>
  typeof cwd === "string" &&
  normalize(cwd) === cwd &&
  (cwd === base || cwd.startsWith(base + "/"));
const missing = () =>
  new WorkspaceError(404, "Relace nepatří do vybraného projektu.");
type History = { session: Session; messages: ChatMessage[] };
export function asSession(thread: Fields): Session {
  return {
    id: thread.id,
    directory: thread.cwd,
    title:
      thread.name ||
      thread.preview?.trim().slice(0, 100) ||
      "Nová relace Codex",
    time: {
      created: thread.createdAt * 1000,
      updated: thread.updatedAt * 1000,
    },
  };
}
function busy(thread: Fields) {
  return (
    thread.status?.type === "active" ||
    thread.turns?.at(-1)?.status === "inProgress"
  );
}
function asPart(item: Fields): Record<string, unknown> {
  switch (item.type) {
    case "userMessage":
      return {
        type: "text",
        text: item.content
          .map((s: Fields) => s.text ?? s.path ?? s.name ?? s.type)
          .join("\n"),
      };
    case "agentMessage":
    case "plan":
      return { type: "text", text: item.text };
    case "reasoning":
      return { type: "reasoning", text: (item.summary ?? []).join("\n") };
    case "commandExecution":
      return {
        type: "tool",
        tool: "Terminál",
        state: {
          title: item.command,
          status: item.status,
          output: item.aggregatedOutput,
          exitCode: item.exitCode,
          cwd: item.cwd,
        },
      };
    case "fileChange":
      return {
        type: "tool",
        tool: "Úpravy souborů",
        state: { status: item.status, changes: item.changes },
      };
    default:
      return {
        type: "tool",
        tool: item.tool ?? item.type,
        state: {
          status: item.status,
          server: item.server,
          result: item.result,
          error: item.error,
        },
      };
  }
}
export function chatMessages(thread: Fields) {
  const messages: ChatMessage[] = [];
  for (const turn of thread.turns ?? []) {
    const assistant: ChatMessage = {
      info: {
        id: turn.id,
        role: "assistant",
        time: { created: (turn.startedAt ?? thread.createdAt) * 1000 },
        modelID: thread.model ?? undefined,
      },
      parts: [],
    };
    for (const item of turn.items) {
      if (item.type === "userMessage") {
        messages.push({
          info: {
            id: item.id,
            role: "user",
            time: { created: item.startedAtMs ?? assistant.info.time?.created },
          },
          parts: [asPart(item)],
        });
      } else assistant.parts.push(asPart(item));
    }
    if (turn.error)
      assistant.info.error = { data: { message: turn.error.message } };
    if (assistant.parts.length || turn.error) messages.push(assistant);
  }
  return messages;
}

type Rpc = typeof codex.call;
async function listThreads(call: Rpc) {
  const rows: Fields[] = [];
  let cursor: string | undefined;
  do {
    const res = await call("thread/list", {
      limit: 100,
      sortKey: "updated_at",
      sourceKinds: ["appServer", "cli", "vscode", "exec"],
      cursor,
    });
    rows.push(...res.data);
    if (res.nextCursor && res.nextCursor === cursor)
      throw new WorkspaceError(502, "Neplatné stránkování Codexu.");
    cursor = res.nextCursor;
  } while (cursor);
  return rows;
}

function requests(id: string) {
  const permissions: Fields[] = [],
    questions: Fields[] = [];
  for (const [key, { params, method }] of codex.approvals) {
    if (params.threadId !== id) continue;
    if (method === "item/tool/requestUserInput") {
      questions.push({
        id: key,
        questions: params.questions.map((q: Fields) => ({
          ...q,
          custom: q.isOther || !q.options?.length,
        })),
      });
    } else
      permissions.push({
        id: key,
        permission: params.command ?? params.reason ?? "Přístup k souborům",
        patterns: {
          cwd: params.cwd,
          reason: params.reason,
          scope:
            params.permissions ??
            params.additionalPermissions ??
            params.grantRoot,
          actions: params.commandActions,
        },
        canRemember:
          method !== "item/permissions/requestApproval" &&
          (!params.availableDecisions ||
            params.availableDecisions.includes("acceptForSession")),
      });
  }
  return { permissions, questions };
}

export function createWorkspace(
  call: Rpc,
  inventory: () => Promise<Project[]>,
  root = config.root,
  historyFile = join(stateDirectory(), "history.json"),
) {
  let archive: History[] | undefined;
  function archives(): History[] {
    if (!archive) {
      try {
        archive = JSON.parse(readFileSync(historyFile, "utf8")) as History[];
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
        archive = [];
      }
    }
    return archive;
  }
  const historical: Project = {
    id: "workspace",
    name: config.managed ? "Správa serveru" : "Workspace",
    relative: config.managed ? "Contabo · celý workspace" : "Workspace",
    directory: root,
  };
  const attached = new Set<string>();
  const active = new Map<string, string>();
  const plans = new Map<string, Fields[]>();
  const streaming = new Map<string, Map<string, string>>();
  const changes = (event: Fields) => {
    active.delete(event.threadId);
    streaming.delete(event.threadId);
    plans.delete(event.threadId);
  };
  if (call === rpc) {
    updates.on("thread/deleted", (e) => {
      changes(e);
      attached.delete(e.threadId);
      for (const [key, request] of codex.approvals)
        if (request.params.threadId === e.threadId) codex.approvals.delete(key);
      updates.emit("change");
    });
    updates.on("turn/started", (e) => {
      changes(e);
      active.set(e.threadId, e.turn.id);
    });
    updates.on("turn/completed", changes);
    updates.on("turn/plan/updated", (e) => plans.set(e.threadId, e.plan));
    updates.on("item/agentMessage/delta", (e) => {
      let items = streaming.get(e.threadId);
      if (!items) {
        items = new Map();
        streaming.set(e.threadId, items);
      }
      items.set(e.itemId, (items.get(e.itemId) || "") + e.delta);
    });
    updates.on("disconnect", () => {
      attached.clear();
      active.clear();
      plans.clear();
      streaming.clear();
    });
  }
  async function project(id: unknown, allowRoot = false) {
    if ((allowRoot || config.managed) && id === historical.id)
      return historical;
    const item = (await inventory()).find((p) => p.id === id);
    if (!item) throw new WorkspaceError(404, "Projekt nebyl nalezen.");
    return item;
  }
  async function owned(id: string, projectId: unknown, turns = false) {
    assertSession(id);
    const scope = await project(projectId, true);
    if (id.startsWith("ses_")) {
      const entry = archives().find((h) => h.session.id === id);
      if (!entry || !under(entry.session.directory, scope.directory))
        throw missing();
      return { entry, thread: undefined };
    }
    const { thread } = await call("thread/read", {
      threadId: id,
      includeTurns: turns,
    });
    if (thread?.id !== id || !under(thread.cwd, scope.directory))
      throw missing();
    return { thread: thread as Fields, entry: undefined };
  }
  const policy = { approvalPolicy: "on-request", sandbox: "workspace-write" };
  async function begin(id: string, prompt: string) {
    const { turn } = await call("turn/start", {
      threadId: id,
      input: [{ type: "text", text: prompt, text_elements: [] }],
    });
    if (turn.status === "inProgress") active.set(id, turn.id);
    updates.emit("change");
  }
  return {
    inventory,
    project,
    async sessions() {
      const [repos, threads] = await Promise.all([
        inventory(),
        listThreads(call),
      ]);
      const byDepth = [...repos].sort(
        (a, b) => b.directory.length - a.directory.length,
      );
      const groups = new Map<string, Membership>();
      function add(row: Session, running: boolean) {
        if (!under(row.directory, root)) return;
        const p =
          byDepth.find((p) => under(row.directory, p.directory)) ?? historical;
        let group = groups.get(p.id);
        if (!group) {
          group = { project: p, sessions: [], status: {} };
          groups.set(p.id, group);
        }
        group.sessions.push(row);
        group.status[row.id] = { type: running ? "busy" : "idle" };
      }
      for (const t of threads)
        if (!t.parentThreadId) add(asSession(t), busy(t) || active.has(t.id));
      for (const item of archives()) add(item.session, false);
      return groupSessions([...groups.values()]);
    },
    async create(projectId: unknown, raw: unknown) {
      const text = validatePrompt(raw);
      const p = await project(projectId, true);
      const { account, requiresOpenaiAuth } = await call("account/read", {
        refreshToken: false,
      });
      if (!account && requiresOpenaiAuth)
        throw new WorkspaceError(401, "Nejprve přihlas Codex přes ChatGPT.");
      const { thread } = await call("thread/start", {
        cwd: p.directory,
        ...policy,
      });
      const id = thread.id;
      assertSession(id);
      if (thread.cwd !== p.directory) throw missing();
      attached.add(id);
      try {
        await begin(id, text);
      } catch (e) {
        if (e instanceof WorkspaceError && e.status !== 504) throw e;
        return { id, projectId: p.id, unconfirmed: true };
      }
      return { id, projectId: p.id };
    },
    async remove(id: string, projectId: unknown) {
      const { entry } = await owned(id, projectId);
      if (!entry) {
        await call("thread/delete", { threadId: id });
        return;
      }
      const remaining = archives().filter((item) => item !== entry);
      const temp = historyFile + "." + randomUUID();
      try {
        writeFileSync(temp, JSON.stringify(remaining), {
          mode: 0o600,
          flag: "wx",
        });
        renameSync(temp, historyFile);
      } finally {
        rmSync(temp, { force: true });
      }
      archive = remaining;
      updates.emit("change");
    },
    async detail(
      id: string,
      projectId: unknown,
      page?: { limit: number; before?: string },
    ) {
      const { thread, entry } = await owned(id, projectId, true);
      const messages = entry?.messages ?? chatMessages(thread!);
      const live = streaming.get(id);
      if (thread && live?.size) {
        const turn = thread.turns.at(-1);
        const last = messages.at(-1);
        if (turn && last && last.info.id === turn.id) {
          for (const [itemId, text] of live) {
            const offset = turn.items
              .filter((i: Fields) => i.type !== "userMessage")
              .findIndex((i: Fields) => i.id === itemId);
            if (offset !== -1) last.parts[offset] = { type: "text", text };
          }
        }
      }
      const cursor = page?.before
        ? messages.findIndex((m) => m.info.id === page.before)
        : messages.length;
      if (cursor < 0)
        throw new WorkspaceError(400, "Neplatný kurzor historie.");
      const start = page ? Math.max(0, cursor - page.limit) : 0;
      return {
        session: entry?.session ?? asSession(thread!),
        messages: messages.slice(start, cursor),
        nextCursor: start ? messages[start].info.id : null,
        status: {
          type: thread && (busy(thread) || active.has(id)) ? "busy" : "idle",
        },
        ...requests(id),
        todos: plans.get(id) ?? [],
        archived: Boolean(entry),
      };
    },
    async prompt(id: string, projectId: unknown, raw: unknown) {
      const text = validatePrompt(raw);
      const { thread } = await owned(id, projectId);
      if (!thread)
        throw new WorkspaceError(
          409,
          "Archiv je pouze ke čtení. Vytvoř novou relaci Codexu.",
        );
      if (active.has(id) || busy(thread))
        throw new WorkspaceError(
          409,
          "Relace už pracuje. Počkej na dokončení nebo ji zastav.",
        );
      if (!attached.has(id)) {
        const resumed = await call("thread/resume", {
          threadId: id,
          cwd: thread.cwd,
          ...policy,
        });
        if (resumed.thread.id !== id || resumed.thread.cwd !== thread.cwd)
          throw missing();
        attached.add(id);
      }
      await begin(id, text);
    },
    async abort(id: string, p: unknown) {
      const { thread } = await owned(id, p, true);
      const turnId =
        active.get(id) ??
        thread?.turns.find((t: Fields) => t.status === "inProgress")?.id;
      if (!turnId) throw new WorkspaceError(409, "Relace právě nepracuje.");
      await call("turn/interrupt", { threadId: id, turnId });
    },
    async reply(
      id: string,
      p: unknown,
      kind: "permission" | "question",
      key: unknown,
      payload: any,
      reject = false,
    ) {
      await owned(id, p);
      const pending = typeof key === "string" && codex.approvals.get(key);
      if (
        !pending ||
        pending.params.threadId !== id ||
        (kind === "question") !==
          (pending.method === "item/tool/requestUserInput")
      )
        throw new WorkspaceError(404, "Požadavek už není aktivní.");
      const approved = ["once", "always"].includes(payload?.reply);
      if (kind === "question") {
        const answers: Record<string, { answers: string[] }> = {};
        if (!reject)
          for (const [i, q] of pending.params.questions.entries()) {
            if (!payload?.answers?.[i]?.length)
              throw new WorkspaceError(400, "Vyplň všechny odpovědi.");
            answers[q.id] = { answers: payload.answers[i] };
          }
        codex.respond(String(key), { answers });
      } else if (pending.method === "item/permissions/requestApproval") {
        codex.respond(String(key), {
          permissions: approved ? pending.params.permissions : {},
          scope: "turn",
        });
      } else {
        const options = pending.params.availableDecisions;
        const decision = !approved
          ? "decline"
          : payload.reply === "always"
            ? "acceptForSession"
            : "accept";
        if (options && !options.includes(decision))
          throw new WorkspaceError(400, "Codex tuto volbu nenabízí.");
        codex.respond(String(key), { decision });
      }
    },
  };
}
const rpc: Rpc = (...args) => codex.call(...args);
export const workspace = createWorkspace(rpc, projects);
