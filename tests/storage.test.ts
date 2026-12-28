import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  writeFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  database,
  closeDatabase,
} from "../src/modules/CoreModule/server/database";
import { historyRepository } from "../src/modules/SessionModule/server/repositories/history";
import { queueRepository } from "../src/modules/SessionModule/server/repositories/queue";
import { logout, session } from "../src/modules/AuthModule/server/sessions";
import { createHash } from "node:crypto";
import type { AstroCookies } from "astro";

test("Atomic import preserves legacy logins, archived messages, queue order and delivery state across restarts", (t) => {
  const root = mkdtempSync(join(tmpdir(), "migration-"));
  const dir = join(root, "astro-ssh-client");
  const original = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = root;
  t.after(() => {
    closeDatabase(dir);
    rmSync(root, { recursive: true, force: true });
    if (original) process.env.XDG_STATE_HOME = original;
    else delete process.env.XDG_STATE_HOME;
  });
  const token = "a".repeat(43);
  const key = createHash("sha256").update(token).digest("hex");
  const cookies = {
    get: () => ({ value: token }),
    delete: () => {},
    set: () => {},
  } as unknown as AstroCookies;
  const request = new Request("http://localhost/", {
    headers: { "user-agent": "demo" },
  });
  const save = (file: string, data: unknown) =>
    writeFileSync(join(dir, file + ".json"), JSON.stringify(data), {
      mode: 0o600,
    });
  const queue = queueRepository(dir);
  const archive = historyRepository(dir);
  mkdirSync(dir);
  save("browser-sessions", [
    [key, { expires: Date.now() + 60000, method: "password", peer: "|demo" }],
  ]);
  save("history", [
    {
      session: { id: "ses_old", directory: "/workspace", title: "Old" },
      messages: [{ info: { id: "1", role: "user" }, parts: [] }],
    },
  ]);
  const first = {
    id: "one",
    text: "first",
    threadId: "session",
    projectId: "abc",
    settings: {},
    dispatched: true,
  };
  const second = { ...first, id: "two", text: "second", dispatched: false };
  save("prompt-queue", [first, first]);
  assert.throws(() => database(dir));
  save("prompt-queue", [first, second]);
  assert.equal(session(cookies, request)?.method, "password");
  assert.equal(statSync(join(dir, "workspace.sqlite")).mode & 0o777, 0o600);
  assert.deepEqual(queue.list("session"), [first, second]);
  assert.equal(queue.claim("one"), false);
  assert.equal(archive.get("ses_old")?.messages.length, 1);
  logout(cookies);
  queue.remove("one");
  archive.delete("ses_old");
  assert(queue.claim("two"));
  closeDatabase(dir);
  assert.equal(session(cookies, request), undefined);
  assert.equal(archive.get("ses_old"), undefined);
  assert.equal(queue.claim("two"), false);
  assert.deepEqual(queue.threads(), ["session"]);
  assert.equal(queue.list("session").length, 1);
  assert.equal(
    database(dir).prepare("PRAGMA integrity_check").get()?.integrity_check,
    "ok",
  );
});
