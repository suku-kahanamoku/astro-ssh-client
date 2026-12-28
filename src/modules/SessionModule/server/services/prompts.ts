import type { CodexThread } from "../../../CodexModule/server/protocol";
import {
  assertSession,
  WorkspaceError,
  validatePrompt,
  type PromptSettings,
} from "../../../CoreModule/contracts";
import {
  updates,
  type codex,
  type Fields,
} from "../../../CodexModule/server/codex";
import { modelCatalog } from "../../../CodexModule/server/catalog";
import { respond } from "../../../CodexModule/server/approvals";
import { busy } from "../transcript";
import type { sessionRuntime } from "../runtime";
import type { promptQueue } from "../prompt-queue";
import type { sessionReader } from "./reader";
import { missing, type sessionAccess } from "./access";

export function promptService(
  call: typeof codex.call,
  access: ReturnType<typeof sessionAccess>,
  runtime: ReturnType<typeof sessionRuntime>,
  queue: ReturnType<typeof promptQueue>,
  starting: Set<string>,
  runningTurn: ReturnType<typeof sessionReader>["runningTurn"],
) {
  const { project, owned } = access;
  const { active, attached, completed } = runtime;
  const policy = { approvalPolicy: "on-request", sandbox: "workspace-write" };
  const { models, selection, clear } = modelCatalog(call);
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
    updates.emit("change", {
      type: "session",
      sessionId: id,
      status: active.has(id) ? "busy" : "idle",
    });
  }
  async function attach(id: string, thread: CodexThread) {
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

  return {
    begin,
    attach,
    models,
    clear,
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
      updates.emit("change", { type: "activity", sessionId: id });
    },
    async abort(id: string, p: unknown) {
      const { thread } = await owned(id, p, true);
      const turnId =
        active.get(id) ??
        thread?.turns?.find((t: Fields) => t.status === "inProgress")?.id;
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
