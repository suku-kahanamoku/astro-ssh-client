import { readdir } from "node:fs/promises";
import { join } from "node:path";

const ignored = new Set(["node_modules", "vendor", ".cache", "graphify-out"]);

export async function localProjects(root: string) {
  const paths: string[] = [];
  // Some projects contain private runtime directories. Skip only inaccessible children.
  async function visit(directory: string, depth: number) {
    const entries = await readdir(directory, { withFileTypes: true }).catch(
      (e: NodeJS.ErrnoException) => {
        if (
          depth &&
          (e.code === "EACCES" || e.code === "ENOENT" || e.code === "EPERM")
        )
          return [];
        throw e;
      },
    );
    if (
      depth &&
      entries.some((e) => e.name === ".git" && (e.isDirectory() || e.isFile()))
    ) {
      paths.push(directory);
    }
    if (depth === 4) return;
    for (const entry of entries) {
      if (
        entry.isDirectory() &&
        entry.name !== ".git" &&
        !ignored.has(entry.name)
      )
        await visit(join(directory, entry.name), depth + 1);
    }
  }
  await visit(root, 0);
  return paths;
}
