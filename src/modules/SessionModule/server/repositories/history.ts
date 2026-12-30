import { database } from "../../../CoreModule/server/database";
import type { Session, ChatMessage } from "../../../CoreModule/contracts";

export function historyRepository(directory: string) {
  const db = () => database(directory);
  return {
    sessions(): Session[] {
      return db()
        .prepare("SELECT metadata FROM archive")
        .all()
        .map((row) => JSON.parse(String(row.metadata)));
    },
    get(id: string): { session: Session; messages: ChatMessage[] } | undefined {
      const row = db()
        .prepare("SELECT metadata,messages FROM archive WHERE id=?")
        .get(id);
      return row
        ? {
            session: JSON.parse(String(row.metadata)),
            messages: JSON.parse(String(row.messages)),
          }
        : undefined;
    },
    rename(id: string, title: string) {
      db()
        .prepare(
          "UPDATE archive SET metadata=json_set(metadata, '$.title', ?) WHERE id=?",
        )
        .run(title, id);
    },
    delete(id: string) {
      db().prepare("DELETE FROM archive WHERE id=?").run(id);
    },
  };
}
