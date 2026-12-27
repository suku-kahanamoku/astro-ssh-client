import test from "node:test";
import assert from "node:assert/strict";
import {
  discoverProjects,
  groupSessions,
  validatePrompt,
} from "../src/modules/WorkspaceModule/contracts";
import {
  createWorkspace,
  type OpenCodeTransport,
} from "../src/modules/WorkspaceModule/server/workspace";
import { checkLocalRequest } from "../src/modules/WorkspaceModule/server/http";

test("subdirectory sessions use their own status and are attributed to the containing project", async () => {
  const project = discoverProjects("/home/workspace", [
    "/home/workspace/php/is",
  ])[0];
  const cwd = project.directory + "/app";
  const history = [
    { id: "ses_nested", title: "Uvnitř", directory: cwd },
    {
      id: "ses_external",
      title: "Mimo",
      directory: "/home/workspace-backup/php/is",
    },
  ];
  const oc: OpenCodeTransport = async (path, directory) => {
    assert.equal(path, "/session/status");
    assert.equal(directory, cwd);
    return { ses_nested: { type: "busy" } };
  };
  const app = createWorkspace(
    oc,
    async () => [project],
    async () => history,
    "/home/workspace",
  );
  assert.deepEqual(
    (await app.sessions()).map((s) => [s.id, s.projectId, s.status]),
    [["ses_nested", project.id, "busy"]],
  );
});

test("uncertain prompt delivery does not delete a newly created session", async () => {
  const project = discoverProjects("/home/workspace", [
    "/home/workspace/php/is",
  ])[0];
  const verbs: string[] = [];
  const oc: OpenCodeTransport = async (path, dir, method) => {
    assert.equal(dir, project.directory);
    verbs.push(method ?? "GET");
    if (path === "/session") return { id: "ses_new" };
    throw new Error("Upstream connection ended before acknowledgment");
  };
  const app = createWorkspace(oc, async () => [project]);
  assert.deepEqual(await app.create(project.id, "Zkontroluj stav"), {
    id: "ses_new",
    projectId: project.id,
    unconfirmed: true,
  });
  assert.deepEqual(verbs, ["POST", "POST"]);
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

test("creates session in selected repository and submits first prompt asynchronously", async () => {
  const project = discoverProjects("/home/workspace", [
    "/home/workspace/php/is",
  ])[0];
  const calls: unknown[] = [];
  const transport: OpenCodeTransport = async (
    path,
    directory,
    method,
    payload,
  ) => {
    calls.push([path, directory, method, payload]);
    return path === "/session" ? { id: "ses_created" } : undefined;
  };
  const app = createWorkspace(transport, async () => [project]);
  await assert.rejects(() => app.create("other", "prompt"), { status: 404 });
  assert.deepEqual(calls, []);
  assert.deepEqual(await app.create(project.id, "  První úkol  "), {
    id: "ses_created",
    projectId: project.id,
  });
  assert.deepEqual(calls, [
    ["/session", "/home/workspace/php/is", "POST", { title: "První úkol" }],
    [
      "/session/ses_created/prompt_async",
      "/home/workspace/php/is",
      "POST",
      { parts: [{ type: "text", text: "První úkol" }] },
    ],
  ]);
  assert.throws(() => validatePrompt(" \n\t"), { status: 400 });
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
