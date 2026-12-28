import { DatabaseSync } from "node:sqlite";
import { chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const connections = new Map<string, DatabaseSync>();
export function transaction<T>(db: DatabaseSync, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = work();
    db.exec("COMMIT");
    return value;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
function legacy(directory: string, file: string): unknown {
  try {
    return JSON.parse(readFileSync(join(directory, file), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}
const authSchema = z.array(
  z.tuple([
    z.string().regex(/^[a-f0-9]{64}$/),
    z.looseObject({
      expires: z.number(),
      peer: z.string(),
      method: z.enum(["password", "google"]),
      account: z.string().optional(),
    }),
  ]),
);
const queueSchema = z.array(
  z.looseObject({
    id: z.string(),
    threadId: z.string(),
    projectId: z.string(),
    text: z.string(),
    settings: z.object({
      model: z.string().optional(),
      effort: z.string().optional(),
    }),
    dispatched: z.boolean().optional(),
  }),
);
const historySchema = z.array(
  z.object({
    session: z.looseObject({
      id: z.string(),
      directory: z.string(),
      title: z.string(),
    }),
    messages: z.array(z.unknown()),
  }),
);

// Publish a complete snapshot once. Original JSON files are retained for offline recovery.
function migrate(db: DatabaseSync, directory: string) {
  const version = db.prepare("PRAGMA user_version").get()?.user_version;
  if (version === 1) return;
  if (version !== 0) throw new Error("Nepodporovaná verze úložiště workspace.");
  db.exec(`
 CREATE TABLE browser (key TEXT PRIMARY KEY, expires INTEGER NOT NULL, data TEXT NOT NULL);
 CREATE INDEX browser_expiry ON browser(expires);
 CREATE TABLE archive (id TEXT PRIMARY KEY, metadata TEXT NOT NULL, messages TEXT NOT NULL);
 CREATE TABLE prompts (seq INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, thread TEXT NOT NULL, data TEXT NOT NULL, dispatched INTEGER NOT NULL DEFAULT 0);
 CREATE INDEX prompts_thread ON prompts(thread,seq);
 `);
  const auth = db.prepare("INSERT INTO browser VALUES(?,?,?)");
  for (const [key, value] of authSchema.parse(
    legacy(directory, "browser-sessions.json"),
  ))
    auth.run(key, value.expires, JSON.stringify(value));
  const archive = db.prepare("INSERT INTO archive VALUES(?,?,?)");
  for (const { session, messages } of historySchema.parse(
    legacy(directory, "history.json"),
  ))
    archive.run(session.id, JSON.stringify(session), JSON.stringify(messages));
  const prompt = db.prepare(
    "INSERT INTO prompts(id,thread,data,dispatched) VALUES(?,?,?,?)",
  );
  for (const item of queueSchema.parse(legacy(directory, "prompt-queue.json")))
    prompt.run(
      item.id,
      item.threadId,
      JSON.stringify(item),
      Number(!!item.dispatched),
    );
  db.exec("PRAGMA user_version=1");
}

export function database(directory: string) {
  const existing = connections.get(directory);
  if (existing) return existing;
  const file = join(directory, "workspace.sqlite");
  const db = new DatabaseSync(file);
  try {
    chmodSync(file, 0o600);
    db.exec(
      "PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL",
    );
    transaction(db, () => {
      migrate(db, directory);
      db.exec(`CREATE TABLE IF NOT EXISTS login_attempts (
        time INTEGER NOT NULL, ip TEXT NOT NULL, account TEXT NOT NULL,
        method TEXT NOT NULL, success INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS login_time ON login_attempts(time);`);
    });
    connections.set(directory, db);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
export function closeDatabase(directory: string) {
  connections.get(directory)?.close();
  connections.delete(directory);
}

export function verifyMigration(directory: string) {
  const db = new DatabaseSync(":memory:");
  try {
    transaction(db, () => migrate(db, directory));
    return db
      .prepare(
        "SELECT (SELECT count(*) FROM browser) AS logins, (SELECT count(*) FROM prompts) AS prompts, (SELECT count(*) FROM archive) AS archived",
      )
      .get();
  } finally {
    db.close();
  }
}
