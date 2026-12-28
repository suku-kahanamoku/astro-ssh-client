import { DatabaseSync } from "node:sqlite";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [file, dest] = process.argv.slice(2);
if (!file || !dest)
  throw new Error("Zadej cestu k workspace.sqlite a nový adresář exportu.");
const db = new DatabaseSync(file, { readOnly: true });
try {
  db.exec("BEGIN");
  if (db.prepare("PRAGMA user_version").get().user_version !== 1)
    throw new Error("Nepodporovaná verze databáze.");
  const sessions = db
    .prepare("SELECT key,data FROM browser ORDER BY rowid")
    .all()
    .map((row) => [row.key, JSON.parse(row.data)]);
  const queue = db
    .prepare("SELECT data,dispatched FROM prompts ORDER BY seq")
    .all()
    .map((row) => ({ ...JSON.parse(row.data), dispatched: !!row.dispatched }));
  const archive = db
    .prepare("SELECT metadata,messages FROM archive")
    .all()
    .map((row) => ({
      session: JSON.parse(row.metadata),
      messages: JSON.parse(row.messages),
    }));
  db.exec("COMMIT");
  mkdirSync(dest, { mode: 0o700 });
  for (const [name, rows] of [
    ["browser-sessions", sessions],
    ["prompt-queue", queue],
    ["history", archive],
  ]) {
    writeFileSync(join(dest, name + ".json"), JSON.stringify(rows), {
      mode: 0o600,
      flag: "wx",
    });
  }
} finally {
  db.close();
}
