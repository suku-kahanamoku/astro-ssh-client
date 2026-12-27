import { DatabaseSync } from "node:sqlite";
import { join, resolve } from "node:path";
import { homedir } from "node:os";
import { existsSync, mkdirSync, writeFileSync, readFileSync } from "node:fs";
const source = process.argv[2];
if (!source) throw Error("Zadej cestu k SQLite databázi historie.");
const dest =
  process.argv[3] ||
  join(
    process.env.XDG_STATE_HOME || join(homedir(), ".local/state"),
    "astro-ssh-client",
    "history.json",
  );
const root = resolve(
  process.env.WORKSPACE_PATH || join(homedir(), "Workspace"),
);
if (!existsSync(source)) {
  console.log("No previous sessions database");
  process.exit(0);
}
const db = new DatabaseSync(source, { readOnly: true });
const messageQuery = db.prepare(
  "select id,time_created,json_extract(data,'$.role') role from message where session_id=? order by time_created,id",
);
const textQuery = db.prepare(
  "select json_extract(data,'$.text') text from part where message_id=? and json_extract(data,'$.type')='text' and coalesce(json_extract(data,'$.synthetic'),0)=0 order by time_created,id",
);
const rows = [];
for (const s of db
  .prepare(
    "select id,title,directory,time_created,time_updated from session order by time_updated desc",
  )
  .all()) {
  if (s.directory !== root && !s.directory.startsWith(root + "/")) continue;
  const messages = messageQuery
    .all(s.id)
    .map((m) => ({
      info: { id: m.id, role: m.role, time: { created: m.time_created } },
      parts: textQuery.all(m.id).map(({ text }) => ({ type: "text", text })),
    }))
    .filter((m) => m.parts.length);
  rows.push({
    session: {
      id: s.id,
      title: "Archiv · " + s.title,
      directory: s.directory,
      time: { created: s.time_created, updated: s.time_updated },
    },
    messages,
  });
}
db.close();
if (rows.length) {
  mkdirSync(join(dest, ".."), { recursive: true, mode: 0o700 });
  const json = JSON.stringify(rows);
  if (!existsSync(dest)) writeFileSync(dest, json, { mode: 0o600, flag: "wx" });
  if (readFileSync(dest, "utf8") !== json)
    throw Error("Existující archiv je jiný. Zvol nový cílový soubor.");
}
console.log(
  "Archived sessions:",
  rows.length,
  "messages:",
  rows.reduce((n, r) => n + r.messages.length, 0),
);
