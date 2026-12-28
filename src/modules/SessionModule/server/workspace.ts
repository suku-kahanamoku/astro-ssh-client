import { asSession, asPart, busy, chatMessages } from "./transcript";
import { requests, respond } from "../../CodexModule/server/approvals";
import { listPages, modelCatalog } from "../../CodexModule/server/catalog";
import { storedList } from "./stored-list";
import { sessionRuntime } from "./runtime";
import { dirname, join, normalize } from "node:path";

import {
  assertSession,
  type PromptSettings,
  groupSessions,
  validatePrompt,
  WorkspaceError,
  type ChatMessage,
  type Session,
  type Project,
  type Membership,
} from "../../CoreModule/contracts";
import { codex, updates, type Fields } from "../../CodexModule/server/codex";
import { stateDirectory } from "../../AuthModule/server/access";
import { projects } from "../../ProjectModule/server/connection";
import { config } from "../../CoreModule/server/config";
import { promptQueue } from "./prompt-queue";

const under = (cwd: string, base: string) =>
  typeof cwd === "string" &&
  normalize(cwd) === cwd &&
  (cwd === base || cwd.startsWith(base + "/"));
const missing = () =>
  new WorkspaceError(404, "Relace nepatří do vybraného projektu.");
type History = { session: Session; messages: ChatMessage[] };
type Rpc = typeof codex.call;
export function createWorkspace(
  call: Rpc,
  inventory: () => Promise<Project[]>,
  root = config.root,
  historyFile = join(stateDirectory(), "history.json"),
) {
  const archive = storedList<History>(historyFile);
  const historical: Project = {
    id: "workspace",
    name: config.managed ? "Správa serveru" : "Workspace",
    relative: config.managed ? "Contabo · celý workspace" : "Workspace",
    directory: root,
  };
  const starting = new Set<string>();
  const queue = promptQueue(join(dirname(historyFile), "prompt-queue.json"), {
    starting,
    canDispatch: (id, thread) => !active.has(id) && !busy(thread),
    owned,
    attach,
    begin,
  });
  const { attached, active, completed, plans, streaming } = sessionRuntime(
    call === rpc,
    queue.discardThreadQueue,
  );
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
      const entry = archive.read().find((h) => h.session.id === id);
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
  const { models, selection } = modelCatalog(call);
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
  function runningTurn(id: string, thread: Fields) {
    return (active.get(id) ??
      thread.turns?.findLast(
        (turn: Fields) =>
          turn.status === "inProgress" && turn.id !== completed.get(id),
      )?.id) as string | undefined;
  }
  return {
    inventory,
    models,
    project,
    flushQueue: queue.flushQueue,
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
      for (const item of archive.read()) add(item.session, false);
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
        queue.discardThreadQueue(id);
        return;
      }
      archive.update((rows) => rows.filter((item) => item !== entry));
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
        entry?.messages ??
        chatMessages(
          thread!,
          streaming.get(id),
          page?.before ? undefined : page?.limit,
        );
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
        queue: queue.list(id),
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
      if (queue.has(id))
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
      queue.enqueue(id, projectId as string, text, options);
    },
    async cancelQueued(id: string, projectId: unknown, itemId: unknown) {
      const { thread } = await owned(id, projectId);
      if (!thread) throw new WorkspaceError(409, "Archiv je pouze ke čtení.");
      queue.cancel(id, itemId);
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
      payload: Fields | undefined,
      reject = false,
    ) {
      await owned(id, p);
      respond(id, kind, key, payload, reject);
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
