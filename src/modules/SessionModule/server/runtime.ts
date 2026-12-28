import { codex, updates, type Fields } from "../../CodexModule/server/codex";
export function sessionRuntime(
  subscribe: boolean,
  discardThreadQueue: (id: string) => void,
) {
  const attached = new Set<string>();
  const active = new Map<string, string>();
  const completed = new Map<string, string>();
  const plans = new Map<string, Fields[]>();
  const streaming = new Map<string, Map<string, string>>();
  const changes = (event: Fields) => {
    active.delete(event.threadId);
    streaming.delete(event.threadId);
    plans.delete(event.threadId);
  };
  if (subscribe) {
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
      updates.emit("change", { type: "session", sessionId: e.threadId });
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
      const prior = items.get(e.itemId) ?? "";
      if (typeof e.delta !== "string") return;
      items.set(e.itemId, prior + e.delta);
      updates.emit("change", {
        type: "delta",
        sessionId: e.threadId,
        turnId: e.turnId ?? active.get(e.threadId),
        itemId: e.itemId,
        offset: prior.length,
        text: e.delta,
      });
    });
    updates.on("disconnect", () => {
      attached.clear();
      active.clear();
      completed.clear();
      plans.clear();
      streaming.clear();
    });
  }
  return { attached, active, completed, plans, streaming };
}
