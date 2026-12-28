import { test } from "node:test";
import assert from "node:assert/strict";
import {
  pageOf,
  projectIndex,
  sessionIndex,
} from "../src/modules/SessionModule/server/services/session-index";
import { events } from "../src/modules/CodexModule/server/events";
import { updates } from "../src/modules/CodexModule/server/codex";
import { cached } from "../src/modules/CoreModule/server/cache";
import { checkResult } from "../src/modules/CodexModule/server/protocol";
import { parseEvent } from "../shared/api/workspace";
import { appendDelta } from "../shared/business/history";
import type { Detail } from "../shared/workspace";

const root = {
  id: "workspace",
  name: "Root",
  relative: "Root",
  directory: "/root",
};
const parent = { ...root, id: "parent", directory: "/root/p" };
const nested = { ...root, id: "child", directory: "/root/p/q" };

test("Project index respects boundaries, deepest repositories and trailing slashes", () => {
  const index = projectIndex([parent, nested], root);
  assert.equal(index("/root/p/q/src"), nested);
  assert.equal(index("/root/p/q/"), nested);
  assert.equal(index("/root/p/"), parent);
  assert.equal(index("/root/p/q2"), parent);
  assert.equal(index("/root2"), undefined);
  assert.equal(index("/root/p/../q"), undefined);
  assert.equal(index("/root/other"), root);
});

test("Stats, search and pagination share a single collection of Codex pages", async () => {
  let calls = 0;
  const index = sessionIndex(
    async (_, params) => {
      calls++;
      const start = Number(params?.cursor ?? 0);
      return {
        data: Array.from({ length: start ? 20 : 100 }, (_, j) => ({
          id: "ses_" + (start + j),
          cwd: (j % 2 ? parent : nested).directory,
          updatedAt: start + j,
          name: j === 4 ? "Žlutý" : "Test",
        })),
        nextCursor: start ? null : "100",
      };
    },
    async () => [parent, nested],
    root,
    () => [],
    new Map([["ses_4", "work"]]),
  );
  const [stats, rows, page] = await Promise.all([
    index.stats(),
    index.sessions(),
    index.page({ limit: 50, offset: 100 }),
  ]);
  assert.equal(calls, 2);
  assert.deepEqual(stats, { running: 1, idle: 119, projects: 2 });
  assert.equal(page.rows.length, 20);
  assert.equal(
    pageOf(rows, {
      search: "zlu",
      project: "child",
      status: "running",
      limit: 50,
      offset: 0,
    }).rows[0].id,
    "ses_4",
  );
  assert.equal(pageOf(rows, { search: "zl", limit: 50, offset: 0 }).total, 120);
  index.status("ses_4", "idle");
  assert.equal((await index.stats()).running, 0);
  assert.equal((await index.sessions())[0].id, "ses_4");
  assert.equal(calls, 2);
  index.clear();
  await index.stats();
  assert.equal(calls, 4);
});
test("A failed read is never cached", async () => {
  let n = 0;
  const cache = cached(async () => {
    if (!n++) throw new Error("offline");
    return n;
  }, 10000);
  await assert.rejects(cache.read());
  assert.equal(await cache.read(), 2);
  assert.equal(await cache.read(), 2);
  assert.throws(
    () => checkResult("thread/read", { thread: { id: "broken" } }),
    { status: 502 },
  );
});

test("Only a scoped SSE reader receives its own text, with gap detection and no duplicate appends", async () => {
  const signal = new AbortController();
  const base = updates.listenerCount("change");
  const general = events(
      signal.signal,
      undefined,
      () => true,
    ).body!.getReader(),
    scoped = events(signal.signal, "a", () => true).body!.getReader();
  await Promise.all([general.read(), scoped.read()]);
  const delta = {
    type: "delta",
    sessionId: "a",
    turnId: "t",
    itemId: "m",
    text: "Hello",
    offset: 0,
  } as const;
  updates.emit("change", { ...delta, sessionId: "b" });
  updates.emit("change", delta);
  updates.emit("change", { type: "sync" });
  const read = async (r: typeof general) =>
    parseEvent(
      new TextDecoder().decode((await r.read()).value).split("data: ")[1],
    );
  assert.deepEqual(await read(general), { type: "sync" });
  assert.deepEqual(await read(scoped), delta);
  signal.abort();
  assert.equal(updates.listenerCount("change"), base);
  const detail = {
    session: { id: "a" },
    activeTurnId: "t",
    status: { type: "busy" },
    messages: [{ info: { id: "t", role: "assistant" }, parts: [] }],
  } as unknown as Detail;
  const next = appendDelta(detail, delta)!;
  assert.equal(next.messages[0].parts[0].text, "Hello");
  assert.equal(appendDelta(next, delta), next);
  assert.equal(appendDelta(next, { ...delta, offset: 9 }), undefined);
  assert.equal(appendDelta(next, { ...delta, sessionId: "b" }), undefined);
});

import { turnRepository } from "../src/modules/SessionModule/server/repositories/turns";
import { chatMessages } from "../src/modules/SessionModule/server/transcript";
test("Bounded Codex pages stitch together multiple messages per turn with a reusable cursor", async () => {
  const turns = Array.from({ length: 120 }, (_, i) => ({
    id: "turn" + i,
    status: "completed",
    items: [
      { type: "userMessage", id: "u" + i, content: [{ text: "question" }] },
      {
        type: "agentMessage",
        id: "a" + i,
        text: "answer",
        phase: "final_answer",
      },
    ],
  }));
  const calls: number[] = [];
  const read = turnRepository(async (method, params) => {
    assert.equal(method, "thread/turns/list");
    const offset = Number(params?.cursor ?? 0);
    calls.push(offset);
    return {
      data: [...turns].reverse().slice(offset, offset + params!.limit),
      nextCursor:
        offset + params!.limit < turns.length
          ? String(offset + params!.limit)
          : null,
    };
  });
  const thread = { id: "test", cwd: "/root" };
  let all: string[] = [];
  let before: string | undefined;
  for (let i = 0; i < 20; i++) {
    const page = await read(thread, { limit: 39, before });
    const messages = chatMessages(
      { ...thread, turns: page },
      undefined,
      39,
      before,
    );
    const end = before
      ? messages.findIndex((m) => m.info.id === before)
      : messages.length;
    assert(end > 0);
    const slice = messages.slice(Math.max(0, end - 39), end);
    all = [...slice.map((m) => m.info.id), ...all];
    if (end <= 39) break;
    before = slice[0].info.id;
  }
  assert.deepEqual(
    all,
    chatMessages({ ...thread, turns }).map((m) => m.info.id),
  );
  assert(calls.length < 14);
});
