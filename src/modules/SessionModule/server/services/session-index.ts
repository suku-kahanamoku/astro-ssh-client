import { dirname, normalize } from "node:path";
import {
  groupSessions,
  type Membership,
  type Project,
  type Session,
  type SessionRow,
} from "../../../CoreModule/contracts";
import { cached } from "../../../CoreModule/server/cache";
import { listPages } from "../../../CodexModule/server/catalog";
import type { codex } from "../../../CodexModule/server/codex";
import { asSession, busy } from "../transcript";
import { filterChoices } from "../../../../../shared/search";

export function under(cwd: string, base: string) {
  return (
    typeof cwd === "string" &&
    normalize(cwd) === cwd &&
    (cwd === base || cwd.startsWith(base + "/"))
  );
}
export function projectIndex(repos: Project[], root: Project) {
  const byPath = new Map(repos.map((p) => [p.directory, p]));
  return (path: string) => {
    if (!under(path, root.directory)) return;
    let dir = path.replace(/\/$/, "");
    while (dir !== root.directory) {
      const repo = byPath.get(dir);
      if (repo) return repo;
      const parent = dirname(dir);
      if (parent === dir) break;
      dir = parent;
    }
    return root;
  };
}
export type SessionFilter = {
  project?: string;
  search?: string;
  status?: "running" | "idle";
  offset: number;
  limit: number;
};
export function pageOf(rows: SessionRow[], filter: SessionFilter) {
  const eligible = rows.filter(
    (row) =>
      (!filter.project || row.projectId === filter.project) &&
      (!filter.status ||
        (filter.status === "idle") === (row.status === "idle")),
  );
  const matches = filterChoices(
    eligible,
    filter.search ?? "",
    (row) => row.title + "\n" + row.projectName,
  );
  const total = matches.length;
  const offset = Math.min(
    filter.offset,
    Math.floor(Math.max(total - 1, 0) / filter.limit) * filter.limit,
  );
  return { total, offset, rows: matches.slice(offset, offset + filter.limit) };
}
export function sessionIndex(
  call: typeof codex.call,
  inventory: () => Promise<Project[]>,
  historical: Project,
  archive: () => Session[],
  active: Map<string, string>,
) {
  let directories = new Map<string, string>();
  const cache = cached(async () => {
    const [repos, threads] = await Promise.all([
      inventory(),
      listPages(call, "thread/list", {
        sortKey: "updated_at",
        sourceKinds: ["appServer", "cli", "vscode", "exec"],
      }),
    ]);
    const lookup = projectIndex(repos, historical);
    const groups = new Map<string, Membership>();
    function add(row: Session, running: boolean) {
      const p = lookup(row.directory);
      if (!p) return;
      let group = groups.get(p.id);
      if (!group) {
        group = { project: p, sessions: [], status: {} };
        groups.set(p.id, group);
      }
      group.sessions.push(row);
      group.status[row.id] = { type: running ? "busy" : "idle" };
    }
    for (const thread of threads)
      if (!thread.parentThreadId)
        add(asSession(thread), busy(thread) || active.has(thread.id));
    for (const row of archive()) add(row, false);
    const rows = groupSessions([...groups.values()]);
    directories = new Map(
      [...groups.values()].flatMap((group) =>
        group.sessions.map((row) => [row.id, group.project.directory] as const),
      ),
    );
    const running = rows.reduce(
      (n, row) => n + Number(row.status !== "idle"),
      0,
    );
    return {
      rows,
      stats: { running, idle: rows.length - running, projects: repos.length },
    };
  }, 15_000);
  return {
    directory: (id: string) => directories.get(id),
    clear: cache.clear,
    status(id: string, status: "idle" | "busy") {
      const snapshot = cache.peek();
      const position = snapshot?.rows.findIndex((row) => row.id === id) ?? -1;
      if (!snapshot || position < 0) {
        cache.clear();
        return;
      }
      const row = snapshot.rows[position];
      if (row.status === status) return;
      const change = status === "busy" ? 1 : -1;
      const rows = snapshot.rows.slice();
      rows.splice(position, 1);
      rows.unshift({
        ...row,
        status,
        time: { created: row.time?.created ?? Date.now(), updated: Date.now() },
      });
      snapshot.rows = rows;
      snapshot.stats = {
        ...snapshot.stats,
        running: snapshot.stats.running + change,
        idle: snapshot.stats.idle - change,
      };
    },
    sessions: async () => (await cache.read()).rows,
    stats: async () => (await cache.read()).stats,
    page: async (filter: SessionFilter) =>
      pageOf((await cache.read()).rows, filter),
  };
}
