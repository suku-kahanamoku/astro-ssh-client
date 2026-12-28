import { randomUUID } from "node:crypto";
import { updates, type Fields } from "../../CodexModule/server/codex";
import {
  WorkspaceError,
  type QueuedPromptRow,
} from "../../CoreModule/contracts";
import { storedList } from "./stored-list";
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
  canDispatch: (id: string, thread: Fields) => boolean;
  owned: (
    id: string,
    projectId: string,
    turns: boolean,
  ) => Promise<{ thread: Fields | undefined }>;
  attach: (id: string, thread: Fields) => Promise<void>;
  begin: (
    id: string,
    prompt: string,
    settings: PromptSettings,
    clientId: string,
  ) => Promise<void>;
}
export function promptQueue(
  file: string,
  { starting, canDispatch, owned, attach, begin }: Delivery,
) {
  const queue = storedList<QueuedPrompt>(file);
  const sendingQueued = new Set<string>();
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
      if (!canDispatch(id, thread)) return;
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
    discardThreadQueue,
    has: (id: string) => queue.read().some((entry) => entry.threadId === id),
    async flushQueue() {
      const ids = new Set(queue.read().map((entry) => entry.threadId));
      await Promise.allSettled([...ids].map(dispatchQueued));
    },

    list(id: string) {
      return queue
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
        }));
    },
    enqueue(
      id: string,
      projectId: string,
      text: string,
      options: PromptSettings,
    ) {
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
            projectId,
            text,
            settings: options,
          },
        ];
      });
      updates.emit("change");
    },
    cancel(id: string, itemId: unknown) {
      const entry = queue
        .read()
        .find((entry) => entry.threadId === id && entry.id === itemId);
      if (!entry) throw new WorkspaceError(404, "Prompt už není ve frontě.");
      if (sendingQueued.has(entry.id))
        throw new WorkspaceError(409, "Prompt se právě odesílá.");
      removeQueued(entry.id);
    },
  };
}
