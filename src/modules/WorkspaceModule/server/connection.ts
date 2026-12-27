import { dirname } from "node:path";
import { execFile } from "node:child_process";
import { config } from "./config";
import { localProjects } from "./projects";
import { promisify } from "node:util";
import { discoverProjects, WorkspaceError } from "../contracts";

const run = promisify(execFile);
const ssh = [
  "-o",
  "BatchMode=yes",
  "-o",
  "StrictHostKeyChecking=yes",
  "-o",
  "ConnectTimeout=6",
  "-o",
  "ForwardAgent=no",
];
const { host, root } = config;
const remote = (host: string, command: string) =>
  run("ssh", [...ssh, host, command], {
    timeout: 8500,
    maxBuffer: 256_000,
  }).then((r) => r.stdout);

let projectCache: ReturnType<typeof fetchProjects> | undefined;
async function fetchProjects() {
  try {
    const paths = host ? await remoteProjects(host) : await localProjects(root);
    return discoverProjects(root, paths);
  } catch {
    if (host)
      throw new WorkspaceError(
        502,
        "Ověř přístup přes SSH a vzdálený WORKSPACE_PATH.",
      );
    throw new WorkspaceError(
      502,
      "Projekty nelze načíst. Ověř WORKSPACE_PATH a přístup k adresáři.",
    );
  }
}

async function remoteProjects(host: string) {
  const quoted = "'" + root.replaceAll("'", "'\\''") + "'";
  const paths = await remote(
    host,
    "find " +
      quoted +
      " -maxdepth 5 \\( -name node_modules -o -name vendor -o -name .cache -o -name graphify-out \\) -prune -o -name .git -print0 -prune",
  );
  return paths.split("\0").filter(Boolean).map(dirname);
}
export function projects() {
  if (!projectCache) {
    const p = fetchProjects();
    projectCache = p;
    void p
      .finally(() => {
        const timer = setTimeout(() => {
          if (projectCache === p) projectCache = undefined;
        }, 8000);
        timer.unref();
      })
      .catch(() => {});
  }
  return projectCache;
}
