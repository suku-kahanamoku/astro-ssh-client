import { randomUUID } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";

import {
  assertSession,
  effortLabels,
  type Effort,
  type PromptModel,
  type PromptSettings,
  type QueuedPromptRow,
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
import { promptQueue } from "./prompt-queue";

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
function finalItems(items: Fields[], status: unknown) {
  const answers = items.filter(
    (item) => item.type === "agentMessage" && item.phase === "final_answer",
  );
  if (answers.length) return answers;
  if (status === "interrupted" || status === "failed") return [];

  // Older providers omit phases. Only a text message after the last activity
  // can stand in for the final answer.
  const last = items.at(-1);
  return last?.type === "agentMessage" && last.phase == null ? [last] : [];
}

export function chatMessages(
  thread: Fields,
  streaming?: ReadonlyMap<string, string>,
) {
  const messages: ChatMessage[] = [];
  for (const turn of thread.turns ?? []) {
    const assistant: ChatMessage = {
      info: {
        id: turn.id,
        role: "assistant",
        time: { created: (turn.startedAt ?? thread.createdAt) * 1000 },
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
      }
    }
    const items = turn.items.filter(
      (item: Fields) => item.type !== "userMessage",
    );
    const working = turn.status === "inProgress";
    assistant.parts = (
      working ? items : finalItems(items, turn.status)
    ).flatMap((item: Fields) => {
      const text =
        working && item.type === "agentMessage"
          ? (streaming?.get(item.id) ?? item.text)
          : item.text;
      if (item.type === "agentMessage")
        return typeof text === "string" && text.trim()
          ? [{ type: "text", text }]
          : [];
      return [asPart(item)];
    });
    if (turn.error)
      assistant.info.error = { data: { message: turn.error.message } };
    if (assistant.parts.length || turn.error) messages.push(assistant);
  }
  return messages;
}

type Rpc = typeof codex.call;
async function listPages(call: Rpc, method: string, params: Fields = {}) {
  const rows: Fields[] = [];
  let cursor: string | undefined;
  do {
    const res = await call(method, {
      limit: 100,
      ...params,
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
  const completed = new Map<string, string>();
  const starting = new Set<string>();
  const sendingQueued = new Set<string>();
  const queue = promptQueue(join(dirname(historyFile), "prompt-queue.json"));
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
      completed.delete(e.threadId);
      attached.delete(e.threadId);
      try {
        discardThreadQueue(e.threadId);
      } catch (error) {
        console.error("Frontu smazané relace se nepodařilo vyčistit.", error);
      }
      for (const [key, request] of codex.approvals)
        if (request.params.threadId === e.threadId) codex.approvals.delete(key);
      updates.emit("change");
    });
    updates.on("turn/started", (e) => {
      changes(e);
      active.set(e.threadId, e.turn.id);
    });
    updates.on("turn/completed", (e) => {
      completed.set(e.threadId, e.turn.id);
      if (!active.has(e.threadId) || active.get(e.threadId) === e.turn.id)
        changes(e);
    });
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
      completed.clear();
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
  async function models(): Promise<PromptModel[]> {
    const rows = await listPages(call, "model/list");
    return rows
      .filter((row) => !row.hidden)
      .map((row) => {
        const efforts = (Object.keys(effortLabels) as Effort[]).filter(
          (level) =>
            row.supportedReasoningEfforts.some(
              (option: Fields) => option.reasoningEffort === level,
            ),
        );
        return {
          model: row.model,
          name: row.displayName || row.model,
          efforts,
          defaultEffort: efforts.includes(row.defaultReasoningEffort)
            ? row.defaultReasoningEffort
            : undefined,
          isDefault: row.isDefault,
        };
      });
  }
  async function selection({
    model,
    effort,
  }: Record<string, unknown>): Promise<PromptSettings> {
    if (model === undefined && effort === undefined) return {};
    const selected = (await models()).find((item) => item.model === model);
    const level = selected?.efforts.find((item) => item === effort);
    if (!selected || (effort !== undefined && !level))
      throw new WorkspaceError(
        400,
        "Vyber dostupný model a podporovanou náročnost.",
      );
    return { model: selected.model, effort: level ?? selected.defaultEffort };
  }
  const input = (text: string) => [{ type: "text", text, text_elements: [] }];
  async function begin(
    id: string,
    prompt: string,
    options: PromptSettings,
    clientUserMessageId?: string,
  ) {
    const { turn } = await call("turn/start", {
      threadId: id,
      ...options,
      input: input(prompt),
      clientUserMessageId,
    });
    if (turn.status === "inProgress" && completed.get(id) !== turn.id)
      active.set(id, turn.id);
    updates.emit("change");
  }
  async function attach(id: string, thread: Fields) {
    if (attached.has(id)) return;
    const resumed = await call("thread/resume", {
      threadId: id,
      cwd: thread.cwd,
      ...policy,
    });
    if (resumed.thread.id !== id || resumed.thread.cwd !== thread.cwd)
      throw missing();
    attached.add(id);
  }
  function removeQueued(id: string) {
    queue.update((entries) =>
      entries.some((entry) => entry.id === id)
        ? entries.filter((entry) => entry.id !== id)
        : entries,
    );
    updates.emit("change");
  }
  function discardThreadQueue(id: string) {
    queue.update((entries) =>
      entries.some((entry) => entry.threadId === id)
        ? entries.filter((entry) => entry.threadId !== id)
        : entries,
    );
  }
  function runningTurn(id: string, thread: Fields) {
    return (active.get(id) ??
      thread.turns?.findLast(
        (turn: Fields) =>
          turn.status === "inProgress" && turn.id !== completed.get(id),
      )?.id) as string | undefined;
  }
  async function dispatchQueued(id: string) {
    const next = queue.read().find((entry) => entry.threadId === id);
    if (!next || starting.has(id)) return;
    starting.add(id);
    try {
      const { thread } = await owned(
        id,
        next.projectId,
        Boolean(next.dispatched),
      );
      if (!thread) return;
      if (next.dispatched) {
        const found = thread.turns?.some((turn: Fields) =>
          turn.items?.some(
            (item: Fields) =>
              item.type === "userMessage" && item.clientId === next.id,
          ),
        );
        if (found) removeQueued(next.id);
        return;
      }
      if (active.has(id) || busy(thread)) return;
      await attach(id, thread);
      if (!queue.read().some((entry) => entry.id === next.id)) return;
      // Record the attempt before sending so a timeout or restart cannot
      // automatically submit the same prompt again.
      queue.update((entries) =>
        entries.map((entry) =>
          entry.id === next.id ? { ...entry, dispatched: true } : entry,
        ),
      );
      sendingQueued.add(next.id);
      updates.emit("change");
      try {
        await begin(id, next.text, next.settings, next.id);
        removeQueued(next.id);
      } finally {
        sendingQueued.delete(next.id);
        updates.emit("change");
      }
    } finally {
      starting.delete(id);
    }
  }
  return {
    inventory,
    models,
    project,
    async flushQueue() {
      const ids = new Set(queue.read().map((entry) => entry.threadId));
      await Promise.allSettled([...ids].map(dispatchQueued));
    },
    async sessions() {
      const [repos, threads] = await Promise.all([
        inventory(),
        listPages(call, "thread/list", {
          sortKey: "updated_at",
          sourceKinds: ["appServer", "cli", "vscode", "exec"],
        }),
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
    async create(
      projectId: unknown,
      raw: unknown,
      settings: Record<string, unknown> = {},
    ) {
      const text = validatePrompt(raw);
      const p = await project(projectId, true);
      const { account, requiresOpenaiAuth } = await call("account/read", {
        refreshToken: false,
      });
      if (!account && requiresOpenaiAuth)
        throw new WorkspaceError(401, "Nejprve přihlas Codex přes ChatGPT.");
      const options = await selection(settings);
      const { thread } = await call("thread/start", {
        model: options.model,
        cwd: p.directory,
        ...policy,
      });
      const id = thread.id;
      assertSession(id);
      if (thread.cwd !== p.directory) throw missing();
      attached.add(id);
      try {
        await begin(id, text, options);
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
        discardThreadQueue(id);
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
    async activity(id: string, projectId: unknown, turnId: string | null) {
      const { thread } = await owned(id, projectId, true);
      const turn = turnId
        ? thread?.turns?.find((item: Fields) => item.id === turnId)
        : thread?.turns?.at(-1);
      if (!turn && turnId) throw missing();
      return (turn?.items ?? [])
        .filter(
          (item: Fields) =>
            item.type === "commandExecution" || item.type === "fileChange",
        )
        .map(asPart);
    },
    async detail(
      id: string,
      projectId: unknown,
      page?: { limit: number; before?: string },
    ) {
      const { thread, entry } = await owned(id, projectId, true);
      const messages =
        entry?.messages ?? chatMessages(thread!, streaming.get(id));
      const cursor = page?.before
        ? messages.findIndex((m) => m.info.id === page.before)
        : messages.length;
      if (cursor < 0)
        throw new WorkspaceError(400, "Neplatný kurzor historie.");
      const start = page ? Math.max(0, cursor - page.limit) : 0;
      return {
        session: entry?.session ?? asSession(thread!),
        promptSettings: thread && {
          model: thread.model ?? undefined,
          effort: thread.reasoningEffort ?? undefined,
        },
        messages: messages.slice(start, cursor),
        nextCursor: start ? messages[start].info.id : null,
        status: {
          type: thread && (busy(thread) || active.has(id)) ? "busy" : "idle",
        },
        activeTurnId: thread && runningTurn(id, thread),
        queue: queue
          .read()
          .filter((entry) => entry.threadId === id)
          .map((entry): QueuedPromptRow => ({
            id: entry.id,
            preview:
              entry.text.length > 180
                ? entry.text.slice(0, 180) + "…"
                : entry.text,
            status: sendingQueued.has(entry.id)
              ? "sending"
              : entry.dispatched
                ? "unconfirmed"
                : "waiting",
          })),
        ...requests(id),
        todos: plans.get(id) ?? [],
        archived: Boolean(entry),
      };
    },
    async prompt(
      id: string,
      projectId: unknown,
      raw: unknown,
      settings: Record<string, unknown> = {},
    ) {
      const text = validatePrompt(raw);
      const { thread } = await owned(id, projectId);
      if (!thread)
        throw new WorkspaceError(
          409,
          "Archiv je pouze ke čtení. Vytvoř novou relaci Codexu.",
        );
      if (queue.read().some((entry) => entry.threadId === id))
        throw new WorkspaceError(
          409,
          "V relaci čekají zprávy ve frontě. Přidej prompt do fronty nebo ji nejdřív vyprázdni.",
        );
      if (starting.has(id) || active.has(id) || busy(thread))
        throw new WorkspaceError(
          409,
          "Relace už pracuje. Počkej na dokončení nebo ji zastav.",
        );
      starting.add(id);
      try {
        const options = await selection(settings);
        await attach(id, thread);
        await begin(id, text, options);
      } finally {
        starting.delete(id);
      }
    },
    async enqueue(
      id: string,
      projectId: unknown,
      raw: unknown,
      settings: Record<string, unknown>,
    ) {
      const text = validatePrompt(raw);
      const { thread } = await owned(id, projectId);
      if (!thread) throw new WorkspaceError(409, "Archiv je pouze ke čtení.");
      const options = await selection(settings);
      queue.update((entries) => {
        if (
          entries.length >= 100 ||
          entries.filter((entry) => entry.threadId === id).length >= 12
        )
          throw new WorkspaceError(409, "Fronta promptů je plná.");
        return [
          ...entries,
          {
            id: randomUUID(),
            threadId: id,
            projectId: projectId as string,
            text,
            settings: options,
          },
        ];
      });
      updates.emit("change");
    },
    async cancelQueued(id: string, projectId: unknown, itemId: unknown) {
      const { thread } = await owned(id, projectId);
      if (!thread) throw new WorkspaceError(409, "Archiv je pouze ke čtení.");
      const entry = queue
        .read()
        .find((entry) => entry.threadId === id && entry.id === itemId);
      if (!entry) throw new WorkspaceError(404, "Prompt už není ve frontě.");
      if (sendingQueued.has(entry.id))
        throw new WorkspaceError(409, "Prompt se právě odesílá.");
      removeQueued(entry.id);
    },
    async steer(
      id: string,
      projectId: unknown,
      raw: unknown,
      expectedTurnId: unknown,
    ) {
      const text = validatePrompt(raw);
      const { thread } = await owned(id, projectId, true);
      if (!thread) throw new WorkspaceError(409, "Archiv je pouze ke čtení.");
      if (
        typeof expectedTurnId !== "string" ||
        runningTurn(id, thread) !== expectedTurnId
      )
        throw new WorkspaceError(
          409,
          "Původní tah už neběží. Zprávu můžeš poslat znovu.",
        );
      await call("turn/steer", {
        threadId: id,
        expectedTurnId,
        input: input(text),
      });
      updates.emit("change");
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
let queueTimer: ReturnType<typeof setInterval> | undefined;
export function startPromptQueue() {
  queueTimer ??= setInterval(() => {
    void workspace
      .flushQueue()
      .catch((error) =>
        console.error("Frontu promptů se nepodařilo načíst.", error),
      );
  }, 2500).unref();
}
