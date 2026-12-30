import { chatUsage } from "./services/usage";
import { WorkspaceError } from "../../CoreModule/contracts";
import { dirname, join } from "node:path";
import { stateDirectory } from "../../AuthModule/server/access";
import { config } from "../../CoreModule/server/config";
import type { Project } from "../../CoreModule/contracts";
import { codex, updates } from "../../CodexModule/server/codex";
import {
  projects,
  invalidateChanges,
} from "../../ProjectModule/server/connection";
import { busy } from "./transcript";
import { sessionRuntime } from "./runtime";
import { promptQueue } from "./prompt-queue";
import { historyRepository } from "./repositories/history";
import { sessionAccess } from "./services/access";
import { sessionReader } from "./services/reader";
import { sessionIndex } from "./services/session-index";
import { promptService } from "./services/prompts";
import type { WorkspaceEvent } from "../../../../shared/api/workspace";

type Rpc = typeof codex.call;
export function createWorkspace(
  call: Rpc,
  inventory: () => Promise<Project[]>,
  root = config.root,
  historyFile = join(stateDirectory(), "history.json"),
) {
  const archive = historyRepository(dirname(historyFile));
  const historical: Project = {
    id: "workspace",
    name: config.managed ? "Správa serveru" : "Workspace",
    relative: config.managed ? "Contabo · celý workspace" : "Workspace",
    directory: root,
  };

  const live = call === rpc;
  const access = sessionAccess(call, inventory, historical, archive);
  const { owned, project } = access;
  const starting = new Set<string>();
  const runtime = sessionRuntime(live, (id) => queue.discardThreadQueue(id));
  const queue = promptQueue(dirname(historyFile), {
    starting,
    owned,
    canDispatch: (id, thread) => !runtime.active.has(id) && !busy(thread),
    attach: (id, thread) => prompts.attach(id, thread),
    begin: (id, text, settings, clientId) =>
      prompts.begin(id, text, settings, clientId),
  });
  const reader = sessionReader(owned, runtime, queue);
  const prompts = promptService(
    call,
    access,
    runtime,
    queue,
    starting,
    reader.runningTurn,
  );
  const index = sessionIndex(
    call,
    inventory,
    historical,
    archive.sessions,
    runtime.active,
  );
  if (live) {
    updates.on("change", (event?: WorkspaceEvent) => {
      if (event?.type === "session" && event.status)
        index.status(event.sessionId, event.status);
      else if (!event || ["session", "sync", "account"].includes(event.type))
        index.clear();
      if (!event || event.type === "account") prompts.clear();
    });
    updates.on("turn/completed", ({ threadId }) => {
      const directory = index.directory(threadId);
      invalidateChanges(
        directory && directory !== root ? directory : undefined,
      );
      updates.emit("change", { type: "projects" });
    });
  }
  return {
    inventory,
    project,
    models: prompts.models,
    flushQueue: queue.flushQueue,
    sessions: index.sessions,
    stats: index.stats,
    page: index.page,
    detail: reader.detail,
    async usage(id: string, projectId: unknown) {
      await owned(id, projectId);
      return chatUsage(call);
    },
    activity: reader.activity,
    async verify(id: string, p: unknown) {
      await owned(id, p);
    },
    create: prompts.create,
    prompt: prompts.prompt,
    abort: prompts.abort,
    reply: prompts.reply,
    enqueue: prompts.enqueue,
    cancelQueued: prompts.cancelQueued,
    steer: prompts.steer,
    async rename(id: string, projectId: unknown, raw: unknown) {
      const title = typeof raw === "string" ? raw.trim() : "";
      if (!title || title.length > 200 || /[\x00-\x1f\x7f]/.test(title))
        throw new WorkspaceError(
          400,
          "Zadej název relace o délce 1 až 200 znaků.",
        );
      const { entry } = await owned(id, projectId);
      if (entry) archive.rename(id, title);
      else await call("thread/name/set", { threadId: id, name: title });
      index.clear();
      updates.emit("change", { type: "session", sessionId: id });
    },
    async remove(id: string, projectId: unknown) {
      const { entry } = await owned(id, projectId);
      if (entry) archive.delete(id);
      else {
        await call("thread/delete", { threadId: id });
        queue.discardThreadQueue(id);
      }
      index.clear();
      updates.emit("change", { type: "session", sessionId: id });
    },
  };
}
const rpc: Rpc = (...args) => codex.call(...args);
export const workspace = createWorkspace(rpc, projects);
let queueTimer: ReturnType<typeof setInterval> | undefined;
export function startPromptQueue() {
  let running = false;
  queueTimer ??= setInterval(() => {
    if (running) return;
    running = true;
    void workspace
      .flushQueue()
      .catch((error) =>
        console.error("Frontu promptů se nepodařilo načíst.", error),
      )
      .finally(() => {
        running = false;
      });
  }, 2500).unref();
}
