import { spawnSync } from "node:child_process";
import { parseEnv } from "node:util";
import test from "node:test";
import assert from "node:assert/strict";
import {
  readFile,
  stat,
  mkdir,
  mkdtemp,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { discoverProjects } from "../src/modules/WorkspaceModule/contracts";
import { workspaceConfig } from "../src/modules/WorkspaceModule/server/config";
import { localProjects } from "../src/modules/WorkspaceModule/server/projects";
import { serve } from "../src/modules/WorkspaceModule/server/opencode";

test("the two paths select local OpenCode without a default SSH host", () => {
  const local = workspaceConfig({
    WORKSPACE_PATH: "~/Vývoj webů/",
    OPENCODE_PATH: "/Apps/Open Code/bin/opencode",
  });
  assert.equal(local.root, join(homedir(), "Vývoj webů"));
  assert.equal(local.executable, "/Apps/Open Code/bin/opencode");
  assert.equal(local.host, undefined);
  assert.equal(local.managed, false);
  assert.throws(
    () => workspaceConfig({ WORKSPACE_PATH: "/" }),
    /WORKSPACE_PATH/,
  );
  assert.throws(
    () => workspaceConfig({ WORKSPACE_PATH: "../other" }),
    /WORKSPACE_PATH/,
  );
  assert.throws(
    () => workspaceConfig({ OPENCODE_PATH: "./opencode --arg" }),
    /OPENCODE_PATH/,
  );
});

test("SSH is opt-in and a managed server uses the server checkout", () => {
  const ssh = workspaceConfig({
    WORKSPACE_SSH_HOST: "dev@server",
    WORKSPACE_PATH: "/srv/code/",
  });
  assert.equal(ssh.host, "dev@server");
  assert.equal(ssh.root, "/srv/code");
  assert.throws(() =>
    workspaceConfig({ WORKSPACE_SSH_HOST: "-oProxyCommand=foo" }),
  );
  const service = workspaceConfig({
    WORKSPACE_ON_SERVER: "1",
    WORKSPACE_SSH_HOST: "ignored",
    WORKSPACE_PATH: "/srv/server",
    OPENCODE_PATH: "/usr/bin/opencode",
  });
  assert.equal(service.managed, true);
  assert.equal(service.host, undefined);
  assert.equal(service.root, "/srv/server");
});

test("Git detection respects the configured workspace, unicode paths and linked worktrees", async (t) => {
  const tmp = await mkdtemp(join(tmpdir(), "ssh-client-test-"));
  t.after(() => rm(tmp, { recursive: true, force: true }));
  const root = join(tmp, "Projekty s mezerami");
  const project = join(root, "Weby", "Žlutý projekt");
  const worktree = join(root, "worktree");
  for (const dir of [
    project,
    join(root, "node_modules", "private"),
    join(tmp, "outside"),
  ])
    await mkdir(join(dir, ".git"), { recursive: true });
  await mkdir(worktree);
  await writeFile(join(worktree, ".git"), "gitdir: ../other");
  await symlink(join(tmp, "outside"), join(root, "shortcut"));
  const projects = discoverProjects(root, await localProjects(root));
  assert.deepEqual(
    projects.map((p) => p.directory).sort(),
    [project, worktree].sort(),
  );
  await assert.rejects(localProjects(join(tmp, "missing")), { code: "ENOENT" });
});

test("OpenCode starts in the selected workspace with private credentials and a separate binary path", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "OpenCode workspace "));
  t.after(() => rm(root, { recursive: true, force: true }));
  const executable = join(root, "fake opencode");
  await writeFile(
    executable,
    [
      "#!/bin/sh",
      "set -eu",
      'test "$PWD/fake opencode" = "$0"',
      'test "$*" = "serve --hostname 127.0.0.1 --port 0"',
      'test -n "$OPENCODE_SERVER_PASSWORD"',
      'test "$OPENCODE_SERVER_USERNAME" = opencode',
      'echo "opencode server listening on http://127.0.0.1:49672"',
    ].join("\n"),
    { mode: 0o700 },
  );
  let onClose!: () => void;
  const closed = new Promise<void>((resolve) => {
    onClose = resolve;
  });
  const result = await serve({ root, executable }, onClose);
  assert.equal(result.base.origin, "http://127.0.0.1:49672");
  assert.match(result.auth, /^Basic /);
  await closed;
  await assert.rejects(
    serve({ root, executable: join(root, "missing") }, () => {}),
    /OPENCODE_PATH/,
  );
});

test("setup writes only machine paths and preserves an existing .env", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ssh-client checkout "));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, ".env");
  const invoke = () =>
    spawnSync(
      process.execPath,
      [join(process.cwd(), "scripts/setup.mjs"), dir, process.execPath],
      { cwd: dir, encoding: "utf8" },
    );
  const first = invoke();
  assert.equal(first.status, 0, first.stderr);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  const env = parseEnv(await readFile(file, "utf8"));
  assert.deepEqual(Object.keys(env).sort(), [
    "OPENCODE_PATH",
    "WORKSPACE_PATH",
  ]);
  assert.equal(env.OPENCODE_PATH, process.execPath);
  assert.equal(env.WORKSPACE_PATH, dir);
  await writeFile(file, "WORKSPACE_PATH=/somewhere");
  assert.notEqual(invoke().status, 0);
  assert.equal(await readFile(file, "utf8"), "WORKSPACE_PATH=/somewhere");
});
