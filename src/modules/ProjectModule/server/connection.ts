import { dirname } from "node:path";
import { execFile } from "node:child_process";
import { config } from "../../CoreModule/server/config";
import { localProjects } from "./projects";
import { promisify } from "node:util";
import {
  discoverProjects,
  WorkspaceError,
  type Project,
  type ProjectWithChanges,
} from "../../CoreModule/contracts";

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
const quote = (path: string) => "'" + path.replaceAll("'", "'\\''") + "'";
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
  const paths = await remote(
    host,
    "find " +
      quote(root) +
      " -maxdepth 5 \\( -name node_modules -o -name vendor -o -name .cache -o -name graphify-out \\) -prune -o -name .git -print0 -prune",
  );
  return paths.split("\0").filter(Boolean).map(dirname);
}

export async function changedFileCount(directory: string) {
  const args = [
    "--no-optional-locks",
    "-c",
    "core.fsmonitor=false",
    "-C",
    directory,
    "status",
    "--porcelain=v1",
    "-z",
    "--renames",
    "--untracked-files=all",
  ];
  try {
    const output = host
      ? await remote(host, "git " + args.map(quote).join(" "))
      : (await run("git", args, { timeout: 8500, maxBuffer: 256_000 })).stdout;
    const records = output.split("\0");
    const files = new Set<string>();
    for (let index = 0; index < records.length - 1; index++) {
      files.add(records[index].slice(3));
      // Rename and copy records include a second path in NUL-delimited output.
      if (/[RC]/.test(records[index].slice(0, 2))) index++;
    }
    return files.size;
  } catch {
    throw new WorkspaceError(502, "Nekomitnuté změny se nepodařilo načíst.");
  }
}

export async function withProjectChangeCounts(projects: Project[]) {
  const rows: ProjectWithChanges[] = [];
  for (let offset = 0; offset < projects.length; offset += 4) {
    const batch = await Promise.all(
      projects.slice(offset, offset + 4).map(async (project) => {
        const changedFiles = await changedFileCount(project.directory).catch(
          () => undefined,
        );
        return { ...project, changedFiles };
      }),
    );
    rows.push(...batch);
  }
  return rows;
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
