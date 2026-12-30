import { chatMessages } from "../src/modules/SessionModule/server/transcript";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import {
  discoverProjects,
  groupSessions,
} from "../src/modules/CoreModule/contracts";
import { createWorkspace } from "../src/modules/SessionModule/server/workspace";
import { checkLocalRequest } from "../src/modules/CoreModule/server/http";
import { changedFileCount } from "../src/modules/ProjectModule/server/connection";

test("Project changes count staged, unstaged, untracked and renamed files once without changing the index", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "workspace-changes-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-C",
        directory,
        "-c",
        "user.name=Workspace test",
        "-c",
        "user.email=workspace@example.test",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ],
      { stdio: "ignore" },
    );
  git("init");
  assert.equal(await changedFileCount(directory), 0);
  writeFileSync(join(directory, "old.txt"), "rename this file");
  git("add", "old.txt");
  git("commit", "-m", "Fixture");
  git("mv", "old.txt", "renamed.txt");
  const staged = join(directory, "staged.txt");
  writeFileSync(staged, "first");
  git("add", "staged.txt");
  writeFileSync(staged, "staged and changed");
  writeFileSync(join(directory, "nový\nsoubor.txt"), "");
  const index = readFileSync(join(directory, ".git", "index"));
  assert.equal(await changedFileCount(directory), 3);
  assert.deepEqual(readFileSync(join(directory, ".git", "index")), index);
  git("commit", "-m", "Record changes");
  git("rm", "--cached", "staged.txt");
  assert.equal(await changedFileCount(directory), 2);
});

test("workspace discovery accepts canonical repositories, not a sibling, traversal or duplicate", () => {
  const projects = discoverProjects("/home/workspace", [
    "/home/workspace/astro/astro-tram",
    "/home/workspace/astro/astro-tram",
    "/home/workspace/astro/../private",
    "/home/workspace-backup/astro/hidden",
    "/home/workspace/php/is",
    "/home/workspace/php/is/node_modules/pkg",
  ]);
  assert.deepEqual(
    projects.map((p) => p.relative),
    ["astro/astro-tram", "php/is"],
  );
});

test("busy and retry states stay active, absent status means idle, sorted newest first", () => {
  const make = (id: string, updated: number) => ({
    id,
    title: id,
    directory: "/home/workspace/php/is",
    time: { updated },
  });
  const p = discoverProjects("/home/workspace", ["/home/workspace/php/is"])[0];
  const rows = groupSessions([
    {
      project: p,
      sessions: [
        make("ses_done", 7),
        make("ses_busy", 3),
        make("ses_retry", 9),
      ],
      status: { ses_busy: { type: "busy" }, ses_retry: { type: "retry" } },
    },
  ]);
  assert.deepEqual(
    rows.map((r) => [r.id, r.status]),
    [
      ["ses_retry", "retry"],
      ["ses_done", "idle"],
      ["ses_busy", "busy"],
    ],
  );
});

test("native terminal input API rejects remote hosts, cross-site requests and unverified POSTs", () => {
  const url = "http://127.0.0.1:4321/api/workspace/terminal/input";
  const request = (headers: HeadersInit) =>
    new Request(url, { method: "POST", headers });
  assert.throws(
    () => checkLocalRequest(request({ Origin: "http://evil.example" })),
    { status: 403 },
  );
  assert.throws(() => checkLocalRequest(request({})), { status: 403 });
  assert.throws(
    () =>
      checkLocalRequest(
        new Request("http://evil.example/api/workspace/projects"),
      ),
    { status: 403 },
  );
  assert.throws(
    () =>
      checkLocalRequest(
        new Request(url, { headers: { "Sec-Fetch-Site": "cross-site" } }),
      ),
    { status: 403 },
  );
  assert.doesNotThrow(() =>
    checkLocalRequest(request({ Origin: "http://127.0.0.1:4321" })),
  );
});

const root = "/home/workspace";
const repo = discoverProjects(root, [root + "/astro/admin"])[0];
const id = "019fa5dc-4fb9-7005-af34-fd33f0f79213";
const thread = {
  id,
  cwd: repo.directory,
  name: "Kontrola",
  status: { type: "idle" },
  createdAt: 100,
  updatedAt: 101,
  turns: [],
};
test("Codex creates a native session and delivers the first turn only to the selected repository", async () => {
  const calls: string[] = [];
  const app = createWorkspace(
    async (method, params) => {
      calls.push(method);
      if (method === "account/read") return { account: { type: "chatgpt" } };
      if (method === "thread/start") {
        assert.equal(params?.cwd, repo.directory);
        assert.equal(params?.approvalPolicy, "on-request");
        return { thread };
      }
      assert.equal(params?.threadId, id);
      assert.equal(params?.input[0].text, "Stav");
      return { turn: { id: "turn", status: "inProgress" } };
    },
    async () => [repo],
    root,
  );
  await assert.rejects(app.create("other", "Stav"), { status: 404 });
  assert.deepEqual(await app.create(repo.id, " Stav "), {
    id,
    projectId: repo.id,
  });
  assert.deepEqual(calls, ["account/read", "thread/start", "turn/start"]);
});
test("Codex does not load or resume a thread owned by a different project", async () => {
  const app = createWorkspace(
    async (method) => {
      assert.equal(method, "thread/read");
      return { thread: { ...thread, cwd: repo.directory + "-other" } };
    },
    async () => [repo],
    root,
  );
  await assert.rejects(app.remove(id, repo.id), { status: 404 });
  await assert.rejects(app.prompt(id, repo.id, "Úkol"), { status: 404 });
  await assert.rejects(app.detail(id, repo.id), { status: 404 });
});

test("Steer targets the current turn and the durable queue starts later prompts in order", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "workspace-prompt-queue-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "history.json");
  let busy = true;
  const submissions: unknown[][] = [];
  const call: Parameters<typeof createWorkspace>[0] = async (
    method,
    params,
  ) => {
    if (method === "thread/read" || method === "thread/resume")
      return {
        thread: {
          ...thread,
          status: { type: busy ? "active" : "idle" },
          turns: busy
            ? [{ id: "running", status: "inProgress", items: [] }]
            : [],
        },
      };
    if (method === "model/list")
      return {
        data: [
          {
            model: "example",
            defaultReasoningEffort: "medium",
            supportedReasoningEfforts: [
              { reasoningEffort: "medium" },
              { reasoningEffort: "high" },
            ],
          },
        ],
      };
    if (method === "turn/steer") {
      submissions.push([method, params?.input[0].text, params?.expectedTurnId]);
      return { turnId: "running" };
    }
    if (method === "turn/start") {
      assert.equal(typeof params?.clientUserMessageId, "string");
      submissions.push([
        method,
        params?.input[0].text,
        params?.model,
        params?.effort,
      ]);
      return { turn: { status: "completed" } };
    }
    throw new Error(method);
  };
  const make = () => createWorkspace(call, async () => [repo], root, file);
  const app = make();
  await app.enqueue(id, repo.id, "První", { model: "example", effort: "high" });
  await app.enqueue(id, repo.id, "Druhý", {});
  await app.enqueue(id, repo.id, "Odebrat", {});
  const detail = await app.detail(id, repo.id);
  assert.equal(detail.activeTurnId, "running");
  await app.cancelQueued(id, repo.id, detail.queue[2].id);
  await assert.rejects(app.steer(id, repo.id, "Stará zpráva", "old"), {
    status: 409,
  });
  await app.steer(id, repo.id, "Úprava", "running");
  const afterRestart = make();
  await afterRestart.flushQueue();
  assert.deepEqual(submissions, [["turn/steer", "Úprava", "running"]]);
  assert.equal((await afterRestart.detail(id, repo.id)).queue.length, 2);
  busy = false;
  await Promise.all([afterRestart.flushQueue(), afterRestart.flushQueue()]);
  assert.equal((await afterRestart.detail(id, repo.id)).queue.length, 1);
  await afterRestart.flushQueue();
  assert.deepEqual(submissions, [
    ["turn/steer", "Úprava", "running"],
    ["turn/start", "První", "example", "high"],
    ["turn/start", "Druhý", undefined, undefined],
  ]);
});

test("Queue preserves a prompt with uncertain delivery without submitting it twice", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "workspace-prompt-uncertain-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "history.json");
  let messageId: string | undefined;
  let confirmed = false;
  let attempts = 0;
  const make = () =>
    createWorkspace(
      async (method, params) => {
        if (method === "turn/start") {
          attempts++;
          messageId = params?.clientUserMessageId;
          throw new Error("transport closed");
        }
        if (method === "thread/read" || method === "thread/resume")
          return {
            thread: {
              ...thread,
              turns: confirmed
                ? [
                    {
                      id: "delivered",
                      items: [
                        {
                          type: "userMessage",
                          id: "message",
                          clientId: messageId,
                          content: [{ text: "Prompt" }],
                        },
                      ],
                    },
                  ]
                : [],
            },
          };
        throw new Error(method);
      },
      async () => [repo],
      root,
      file,
    );
  const app = make();
  await app.enqueue(id, repo.id, "Prompt", {});
  await app.flushQueue();
  const afterRestart = make();
  await afterRestart.flushQueue();
  assert.equal(
    (await afterRestart.detail(id, repo.id)).queue[0].status,
    "unconfirmed",
  );
  assert.equal(attempts, 1);
  confirmed = true;
  await afterRestart.flushQueue();
  assert.deepEqual((await afterRestart.detail(id, repo.id)).queue, []);
  assert.equal(attempts, 1);
});
test("Codex lists and resumes stored threads and reads the old archive without starting it", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "workspace-history-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "history.json");
  const calls: string[] = [];
  const archived = {
    session: {
      id: "ses_archive",
      title: "Archiv",
      directory: repo.directory,
      time: { updated: 10 },
    },
    messages: [],
  };
  const other = {
    ...archived,
    session: {
      ...archived.session,
      id: "ses_other",
      directory: root + "-copy",
    },
  };
  writeFileSync(file, JSON.stringify([archived, other]));
  const app = createWorkspace(
    async (method) => {
      calls.push(method);
      if (method === "thread/list")
        return {
          data: [
            thread,
            {
              ...thread,
              id: "019fa5dc-4fb9-7005-af34-fd33f0f79214",
              cwd: root + "-copy",
            },
          ],
        };
      if (method === "turn/start") return { turn: { status: "completed" } };
      return { thread };
    },
    async () => [repo],
    root,
    file,
  );
  assert.deepEqual(
    (await app.sessions()).map((s) => s.id),
    [id, archived.session.id],
  );
  assert.ok((await app.detail(archived.session.id, repo.id)).archived);
  await assert.rejects(app.prompt(archived.session.id, repo.id, "prompt"), {
    status: 409,
  });
  await assert.rejects(app.remove(other.session.id, repo.id), { status: 404 });
  await assert.rejects(app.rename(other.session.id, repo.id, "Jiná"), {
    status: 404,
  });
  await assert.rejects(app.rename(archived.session.id, repo.id, "  "), {
    status: 400,
  });
  await app.rename(archived.session.id, repo.id, " Archivní název ");
  assert.equal(
    (await app.detail(archived.session.id, repo.id)).session.title,
    "Archivní název",
  );
  await app.remove(archived.session.id, repo.id);
  await assert.rejects(app.detail(archived.session.id, repo.id), {
    status: 404,
  });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), [archived, other]);
  const restarted = createWorkspace(
    async () => ({ data: [] }),
    async () => [repo],
    root,
    file,
  );
  await assert.rejects(restarted.detail(archived.session.id, repo.id), {
    status: 404,
  });
  await assert.rejects(restarted.detail(other.session.id, "workspace"), {
    status: 404,
  });
  await app.prompt(id, repo.id, "prompt");
  assert.deepEqual(calls, [
    "thread/list",
    "thread/read",
    "thread/resume",
    "turn/start",
  ]);
});
test("Codex shows activity only during a turn and keeps its final answer and any error", () => {
  const items = [
    { id: "a", type: "userMessage", content: [{ type: "text", text: "Git?" }] },
    { type: "reasoning", summary: ["Ověřím stav."] },
    {
      type: "commandExecution",
      command: "git status",
      status: "completed",
      aggregatedOutput: "clean",
    },
    { type: "plan", text: "Další krok" },
    { type: "agentMessage", text: "Průběh", phase: "commentary" },
    {
      type: "agentMessage",
      text: "Rozpracovaná odpověď",
      phase: "partial_answer",
    },
    {
      id: "answer",
      type: "agentMessage",
      text: "Hotovo",
      phase: "final_answer",
    },
  ];
  const live = chatMessages(
    { ...thread, turns: [{ id: "turn", status: "inProgress", items }] },
    new Map([["answer", "Hoto"]]),
  );
  assert.deepEqual(
    live[1].parts.map((part) => part.type),
    ["reasoning", "tool", "text", "text", "text", "text"],
  );
  assert.equal(live[1].parts.at(-1)?.text, "Hoto");

  const messages = chatMessages({
    ...thread,
    model: "current-model",
    turns: [
      { id: "turn", status: "completed", items },
      {
        id: "bad",
        status: "failed",
        items: [items[2]],
        error: { message: "incomplete" },
      },
      { id: "stopped", status: "interrupted", items: [items[2], items[4]] },
      {
        id: "legacy",
        status: "completed",
        items: [items[2], { type: "agentMessage", text: "Starší odpověď" }],
      },
    ],
  });
  assert.deepEqual(
    messages.map((x) => x.info.role),
    ["user", "assistant", "assistant", "assistant"],
  );
  assert.equal(messages[1].info.id, live[1].info.id);
  assert.deepEqual(messages[1].parts, [{ type: "text", text: "Hotovo" }]);
  assert.equal(messages[1].info.modelID, undefined);
  assert.deepEqual(messages[2].parts, []);
  assert.ok(messages[2].info.error);
  assert.deepEqual(messages[3].parts, [
    { type: "text", text: "Starší odpověď" },
  ]);
});
test("Codex checks authorization before creating a thread, and does not retry an uncertain turn", async () => {
  let logged = false;
  const app = createWorkspace(
    async (method) => {
      if (method === "account/read")
        return {
          account: logged ? { type: "chatgpt" } : null,
          requiresOpenaiAuth: true,
        };
      if (method === "thread/start") return { thread };
      throw new Error("transport closed");
    },
    async () => [repo],
    root,
  );
  await assert.rejects(app.create(repo.id, "test"), { status: 401 });
  logged = true;
  assert.equal((await app.create(repo.id, "test")).unconfirmed, true);
});

test("deleting an idle or running session targets only its verified Codex thread", async () => {
  for (const type of ["idle", "active"]) {
    const calls: string[] = [];
    const app = createWorkspace(
      async (method, params) => {
        calls.push(method);
        assert.equal(params?.threadId, id);
        if (method === "thread/read")
          return { thread: { ...thread, status: { type } } };
        assert.deepEqual(params, { threadId: id });
        return {};
      },
      async () => [repo],
      root,
    );
    await app.remove(id, repo.id);
    assert.deepEqual(calls, ["thread/read", "thread/delete"]);
  }
});

test("Codex validates the model and effort before starting a session and forwards both on every turn", async () => {
  const turns: unknown[] = [];
  let starts = 0;
  let settings = { model: "example", reasoningEffort: "medium" };
  const app = createWorkspace(
    async (method, params) => {
      switch (method) {
        case "model/list":
          return {
            data: [
              { hidden: true, model: "hidden" },
              {
                model: "example",
                displayName: "Example",
                isDefault: true,
                defaultReasoningEffort: "medium",
                supportedReasoningEfforts: ["medium", "xhigh"].map(
                  (reasoningEffort) => ({ reasoningEffort }),
                ),
              },
            ],
          };
        case "account/read":
          return { account: { type: "chatgpt" } };
        case "thread/start":
          starts++;
          assert.equal(params?.model, "example");
          return { thread };
        case "thread/read":
          return { thread: { ...thread, ...settings } };
        case "turn/start":
          turns.push([params?.model, params?.effort]);
          if (params?.model)
            settings = { model: params.model, reasoningEffort: params.effort };
          return { turn: { status: "completed" } };
        default:
          throw new Error(method);
      }
    },
    async () => [repo],
    root,
  );
  assert.deepEqual(
    (await app.models()).map((m) => m.efforts),
    [["medium", "xhigh"]],
  );
  await assert.rejects(app.create(repo.id, "Test", { model: "hidden" }), {
    status: 400,
  });
  await assert.rejects(
    app.create(repo.id, "Test", { model: "example", effort: "low" }),
    { status: 400 },
  );
  assert.equal(starts, 0);
  await app.create(repo.id, "Test", { model: "example", effort: "xhigh" });
  assert.deepEqual((await app.detail(id, repo.id)).promptSettings, {
    model: "example",
    effort: "xhigh",
  });
  await app.prompt(id, repo.id, "Další", {
    model: "example",
    effort: "medium",
  });
  assert.deepEqual(turns, [
    ["example", "xhigh"],
    ["example", "medium"],
  ]);
  assert.deepEqual((await app.detail(id, repo.id)).promptSettings, {
    model: "example",
    effort: "medium",
  });
});

test("Turn activity separates command and file details from final answers and verifies project ownership", async () => {
  const turns = [
    {
      id: "first",
      items: [
        {
          type: "commandExecution",
          command: "npm test",
          aggregatedOutput: "passed",
        },
        { type: "agentMessage", phase: "final_answer", text: "Done" },
      ],
    },
    {
      id: "last",
      items: [
        { type: "reasoning", summary: ["progress"] },
        { type: "fileChange", changes: [{ path: "test.ts", diff: "+ test" }] },
      ],
    },
  ];
  const app = createWorkspace(
    async () => ({ thread: { ...thread, turns } }),
    async () => [repo],
    root,
  );
  assert.deepEqual(
    (await app.activity(id, repo.id, null)).map(
      (item: Record<string, unknown>) => item.tool,
    ),
    ["Úpravy souborů"],
  );
  const state = (await app.activity(id, repo.id, "first"))[0].state;
  assert.ok(state && typeof state === "object" && "output" in state);
  assert.equal(state.output, "passed");
  await assert.rejects(app.activity(id, repo.id, "absent"), { status: 404 });
  await assert.rejects(app.activity(id, "other", "first"), { status: 404 });
  assert.equal(chatMessages({ ...thread, turns })[0].parts[0].text, "Done");
});

test("Paged session history joins exactly at the cursor and rejects invalid cursors", async () => {
  const turns = Array.from({ length: 45 }, (_, i) => ({
    id: "turn" + i,
    items: [{ type: "agentMessage", phase: "final_answer", text: "answer" }],
  }));
  const app = createWorkspace(
    async () => ({ thread: { ...thread, turns } }),
    async () => [repo],
    root,
  );
  const latest = await app.detail(id, repo.id, { limit: 40 });
  assert.equal(latest.nextCursor, "turn5");
  const older = await app.detail(id, repo.id, {
    limit: 40,
    before: latest.nextCursor!,
  });
  assert.equal(older.nextCursor, null);
  assert.deepEqual(
    [...older.messages, ...latest.messages],
    (await app.detail(id, repo.id)).messages,
  );
  await assert.rejects(
    app.detail(id, repo.id, { limit: 40, before: "invalid" }),
    { status: 400 },
  );
});

test("Session header shows remaining account quota and distinguishes zero from unavailable", async () => {
  const { usageLabel } = await import("../shared/business/usage");
  let primary: unknown = { usedPercent: 22, windowDurationMins: 10080 };
  let reads = 0;
  const app = createWorkspace(
    async (method) => {
      if (method === "thread/read") return { thread };
      assert.equal(method, "account/rateLimits/read");
      reads++;
      return {
        rateLimits: { primary: { usedPercent: 99 } },
        rateLimitsByLimitId: { codex: { primary } },
      };
    },
    async () => [repo],
    root,
  );
  await assert.rejects(app.usage(id, "other"), { status: 404 });
  assert.equal(reads, 0);
  for (const [used, expected] of [
    [22, "78 %"],
    [0, "100 %"],
    [100, "0 %"],
    [105, "0 %"],
    [null, "—"],
  ] as const) {
    primary = { usedPercent: used, windowDurationMins: 10080 };
    assert.equal(usageLabel(await app.usage(id, repo.id)).short, expected);
  }
  primary = null;
  assert.match(usageLabel(await app.usage(id, repo.id)).full, /není dostupný/);
});
