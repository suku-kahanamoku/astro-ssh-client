import { database, transaction } from "../../../CoreModule/server/database";
import { WorkspaceError } from "../../../CoreModule/contracts";
import type { QueuedPrompt } from "../prompt-queue";

export function queueRepository(directory: string) {
  const db = () => database(directory);
  return {
    threads() {
      return db()
        .prepare("SELECT DISTINCT thread FROM prompts")
        .all()
        .map((row) => String(row.thread));
    },
    list(thread: string): QueuedPrompt[] {
      return db()
        .prepare(
          "SELECT data,dispatched FROM prompts WHERE thread=? ORDER BY seq",
        )
        .all(thread)
        .map((row) => ({
          ...JSON.parse(String(row.data)),
          dispatched: !!row.dispatched,
        }));
    },
    has(thread: string) {
      return !!db()
        .prepare("SELECT 1 FROM prompts WHERE thread=? LIMIT 1")
        .get(thread);
    },
    claim(id: string) {
      return (
        db()
          .prepare(
            "UPDATE prompts SET dispatched=1 WHERE id=? AND dispatched=0",
          )
          .run(id).changes === 1
      );
    },
    remove(id: string) {
      db().prepare("DELETE FROM prompts WHERE id=?").run(id);
    },
    discard(thread: string) {
      db().prepare("DELETE FROM prompts WHERE thread=?").run(thread);
    },
    enqueue(item: QueuedPrompt) {
      const store = db();
      transaction(store, () => {
        const row = store
          .prepare(
            "SELECT COUNT(*) AS n, COUNT(*) FILTER(WHERE thread=?) AS local FROM prompts",
          )
          .get(item.threadId)!;
        if (Number(row.n) >= 100 || Number(row.local) >= 12)
          throw new WorkspaceError(409, "Fronta promptů je plná.");
        store
          .prepare("INSERT INTO prompts(id,thread,data) VALUES(?,?,?)")
          .run(item.id, item.threadId, JSON.stringify(item));
      });
    },
  };
}
