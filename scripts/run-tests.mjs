import { mkdtempSync, rmSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

const state = mkdtempSync(join(tmpdir(), "workspace-unit-"));
try {
  const tests = readdirSync("tests")
    .filter((name) => name.endsWith(".test.ts"))
    .map((name) => join("tests", name));
  const run = spawnSync(
    process.execPath,
    ["--import", "tsx", "--test", ...tests],
    {
      env: {
        ...process.env,
        XDG_STATE_HOME: state,
        WORKSPACE_ON_SERVER: "0",
        WORKSPACE_SSH_HOST: "",
      },
      stdio: "inherit",
    },
  );
  if (run.error) throw run.error;
  process.exitCode = run.status ?? 1;
} finally {
  rmSync(state, { recursive: true, force: true });
}
