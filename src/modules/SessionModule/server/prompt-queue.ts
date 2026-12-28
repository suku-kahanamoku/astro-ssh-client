import type { CodexThread } from "../../CodexModule/server/protocol";
import { randomUUID } from "node:crypto";
import { updates, type Fields } from "../../CodexModule/server/codex";
import {
  WorkspaceError,
  type QueuedPromptRow,
} from "../../CoreModule/contracts";
import { queueRepository } from "./repositories/queue";
import type { PromptSettings } from "../../CoreModule/contracts";

export interface QueuedPrompt {
  id: string;
  threadId: string;
  projectId: string;
  text: string;
  settings: PromptSettings;
  dispatched?: boolean;
}

interface Delivery {
  starting: Set<string>;
  canDispatch: (id: string, thread: CodexThread) => boolean;
  owned: (
    id: string,
    projectId: string,
    turns: boolean,
  ) => Promise<{ thread: CodexThread | undefined }>;
  attach: (id: string, thread: CodexThread) => Promise<void>;
  begin: (
    id: string,
    prompt: string,
    settings: PromptSettings,
    clientId: string,
  ) => Promise<void>;
}
export function promptQueue(
  directory: string,
  { starting, canDispatch, owned, attach, begin }: Delivery,
) {
  const queue = queueRepository(directory);
  const sendingQueued = new Set<string>();
  function changed(sessionId: string) {
    updates.emit("change", { type: "queue", sessionId });
  }
  function removeQueued(thread: string, id: string) {
    queue.remove(id);
    changed(thread);
  }
  const discardThreadQueue = queue.discard;
  async function dispatchQueued(id: string) {
    const next = queue.list(id)[0];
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
        if (found) removeQueued(id, next.id);
        return;
      }
      if (!canDispatch(id, thread)) return;
      await attach(id, thread);
      // Commit the attempt before sending. A timeout or process restart must not replay it.
      if (!queue.claim(next.id)) return;
      sendingQueued.add(next.id);
      changed(id);
      try {
        await begin(id, next.text, next.settings, next.id);
        removeQueued(id, next.id);
      } finally {
        sendingQueued.delete(next.id);
        changed(id);
      }
    } finally {
      starting.delete(id);
    }
  }
  return {
    discardThreadQueue,
    has: queue.has,
    async flushQueue() {
      const ids = queue.threads();
      for (let i = 0; i < ids.length; i += 4) {
        const results = await Promise.allSettled(
          ids.slice(i, i + 4).map(dispatchQueued),
        );
        for (const entry of results)
          if (entry.status === "rejected")
            console.warn("Doručení z fronty se nepotvrdilo.");
      }
    },

    list(id: string) {
      return queue.list(id).map((entry): QueuedPromptRow => ({
        id: entry.id,
        preview:
          entry.text.length > 180 ? entry.text.slice(0, 180) + "…" : entry.text,
        status: sendingQueued.has(entry.id)
          ? "sending"
          : entry.dispatched
            ? "unconfirmed"
            : "waiting",
      }));
    },
    enqueue(
      id: string,
      projectId: string,
      text: string,
      options: PromptSettings,
    ) {
      queue.enqueue({
        id: randomUUID(),
        threadId: id,
        projectId,
        text,
        settings: options,
      });
      changed(id);
    },
    cancel(id: string, itemId: unknown) {
      const entry = queue.list(id).find((entry) => entry.id === itemId);
      if (!entry) throw new WorkspaceError(404, "Prompt už není ve frontě.");
      if (sendingQueued.has(entry.id))
        throw new WorkspaceError(409, "Prompt se právě odesílá.");
      removeQueued(id, entry.id);
    },
  };
}
