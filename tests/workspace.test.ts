import test from "node:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import {
  discoverProjects,
  groupSessions,
} from "../src/modules/WorkspaceModule/contracts";
import {
  createWorkspace,
  chatMessages,
} from "../src/modules/WorkspaceModule/server/workspace";
import { checkLocalRequest } from "../src/modules/WorkspaceModule/server/http";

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
  await app.remove(archived.session.id, repo.id);
  await assert.rejects(app.detail(archived.session.id, repo.id), {
    status: 404,
  });
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), [other]);
  await app.prompt(id, repo.id, "prompt");
  assert.deepEqual(calls, [
    "thread/list",
    "thread/read",
    "thread/resume",
    "turn/start",
  ]);
});
test("Codex renders user text, commands, agent messages and failed turns in order", () => {
  const items = [
    { id: "a", type: "userMessage", content: [{ type: "text", text: "Git?" }] },
    {
      type: "commandExecution",
      command: "git status",
      status: "completed",
      aggregatedOutput: "clean",
    },
    { type: "agentMessage", text: "Hotovo" },
  ];
  const messages = chatMessages({
    ...thread,
    turns: [
      { id: "turn", items },
      { id: "bad", items: [], error: { message: "incomplete" } },
    ],
  });
  assert.deepEqual(
    messages.map((x) => x.info.role),
    ["user", "assistant", "assistant"],
  );
  assert.equal(messages[1].parts[1].text, "Hotovo");
  assert.ok(messages[2].info.error);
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
