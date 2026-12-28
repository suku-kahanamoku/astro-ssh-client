import type { CodexThread } from "../../../CodexModule/server/protocol";
import { createHash } from "node:crypto";
import { WorkspaceError, type Detail } from "../../../CoreModule/contracts";
import type { Fields } from "../../../CodexModule/server/codex";
import { requests } from "../../../CodexModule/server/approvals";
import type { sessionRuntime } from "../runtime";
import type { promptQueue } from "../prompt-queue";
import { asSession, asPart, busy, chatMessages } from "../transcript";
import { missing, type sessionAccess } from "./access";

export function sessionReader(
  owned: ReturnType<typeof sessionAccess>["owned"],
  runtime: ReturnType<typeof sessionRuntime>,
  queue: ReturnType<typeof promptQueue>,
) {
  const { active, streaming, plans, completed } = runtime;
  function runningTurn(id: string, thread: CodexThread) {
    return (active.get(id) ??
      thread.turns?.findLast(
        (turn: Fields) =>
          turn.status === "inProgress" && turn.id !== completed.get(id),
      )?.id) as string | undefined;
  }

  return {
    runningTurn,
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
    ): Promise<Detail> {
      const { thread, entry } = await owned(id, projectId, page ?? true);
      const messages =
        entry?.messages ??
        chatMessages(thread!, streaming.get(id), page?.limit, page?.before);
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
        messages: messages.slice(start, cursor).map((message) => ({
          ...message,
          revision: createHash("sha256")
            .update(JSON.stringify(message))
            .digest("base64url")
            .slice(0, 16),
        })),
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
  };
}
