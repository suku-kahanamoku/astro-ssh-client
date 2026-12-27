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

test("the two paths select local Codex without a default SSH host", () => {
  const local = workspaceConfig({
    WORKSPACE_PATH: "~/Vývoj webů/",
    CODEX_PATH: "/Apps/Codex CLI/bin/codex",
  });
  assert.equal(local.root, join(homedir(), "Vývoj webů"));
  assert.equal(local.executable, "/Apps/Codex CLI/bin/codex");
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
    () => workspaceConfig({ CODEX_PATH: "./codex --arg" }),
    /CODEX_PATH/,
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
    CODEX_PATH: "/usr/bin/codex",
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
  assert.deepEqual(Object.keys(env).sort(), ["CODEX_PATH", "WORKSPACE_PATH"]);
  assert.equal(env.CODEX_PATH, process.execPath);
  assert.equal(env.WORKSPACE_PATH, dir);
  await writeFile(file, "WORKSPACE_PATH=/somewhere");
  assert.notEqual(invoke().status, 0);
  assert.equal(await readFile(file, "utf8"), "WORKSPACE_PATH=/somewhere");
});
