import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { resolve, dirname, relative } from "node:path";
import ts from "typescript";

test("Shared contracts are portable and module imports stay acyclic", () => {
  const graph = new Map<string, Set<string>>();
  for (const dir of ["src/modules", "shared"]) {
    const files = readdirSync(dir, { recursive: true, encoding: "utf8" });
    for (const name of files.filter((f) => /\.(tsx?|astro)$/.test(f))) {
      const path = resolve(dir, name);
      const imports = ts.preProcessFile(
        readFileSync(path, "utf8"),
      ).importedFiles;
      for (const { fileName } of imports) {
        if (dir === "shared") {
          assert(
            fileName.startsWith(".") &&
              !relative(dir, resolve(dirname(path), fileName)).startsWith(".."),
            name + " imports " + fileName,
          );
          continue;
        }
        if (!fileName.startsWith(".")) continue;
        const target = relative(dir, resolve(dirname(path), fileName));
        if (target.startsWith("..")) continue;
        const from = name.split("/")[0],
          to = target.split("/")[0];
        if (!name.includes("/server/") && !name.endsWith(".astro"))
          assert(!target.includes("/server/"), name + " imports server code");
        if (from === to) continue;
        if (!graph.has(from)) graph.set(from, new Set());
        graph.get(from)!.add(to);
      }
    }
  }
  function visit(current: string, parents: string[]) {
    assert(!parents.includes(current), [...parents, current].join(" -> "));
    for (const to of graph.get(current) ?? []) visit(to, [...parents, current]);
  }
  for (const module of graph.keys()) visit(module, []);
});
