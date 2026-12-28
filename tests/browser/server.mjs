import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  rmSync,
  copyFileSync,
  chmodSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
const temp = mkdtempSync(join(tmpdir(), "workspace-e2e-"));
const root = join(temp, "projects");
const state = join(temp, "astro-ssh-client");
mkdirSync(state, { mode: 0o700 });
const project = join(root, "Žlutý projekt");
mkdirSync(project, { recursive: true });
execFileSync("git", ["init", "--quiet", project]);
writeFileSync(join(project, "demo.txt"), "Test");
for (let i = 0; i < 80; i++)
  mkdirSync(join(root, "repo-" + i, ".git"), { recursive: true });
writeFileSync(
  join(state, "workspace-access.txt"),
  "Uživatel: workspace\nHeslo: fixture-password\n",
  { mode: 0o600 },
);
const mockDir = mkdtempSync(resolve(".astro", "browser-mock-"));
const mock = join(mockDir, "mock-codex.mjs");
copyFileSync("tests/browser/mock-codex.mjs", mock);
chmodSync(mock, 0o700);
Object.assign(process.env, {
  HOST: "127.0.0.1",
  PORT: "14329",
  XDG_STATE_HOME: temp,
  WORKSPACE_ON_SERVER: "0",
  WORKSPACE_SSH_HOST: "",
  WORKSPACE_PATH: root,
  CODEX_PATH: mock,
});
process.on("exit", () => {
  rmSync(temp, { recursive: true, force: true });
  rmSync(mockDir, { recursive: true, force: true });
});
execFileSync(mock, [], { cwd: root, input: "" });
process.once("SIGTERM", () => process.exit());
await import(
  pathToFileURL(resolve(process.env.TEST_BUILD || "dist", "server/entry.mjs"))
    .href
);
