import assert from "node:assert/strict";
import test from "node:test";
import { filterChoices } from "../shared/search";

const projects = ["astro/Žluťoučký", "next/Žlab", "web/Zoo"];
const search = (input: string) =>
  filterChoices(projects, input, (name) => name);

test("search starts at three trimmed characters and resets when shortened", () => {
  assert.equal(search("  žl "), projects);
  assert.deepEqual(search("ZLU"), [projects[0]]);
  assert.equal(search("ž"), projects);
  assert.equal(search(""), projects);
});

test("search matches paths, accented substrings and aliases", () => {
  assert.deepEqual(search("oUcK"), [projects[0]]);
  assert.deepEqual(search("XT/Ž"), [projects[1]]);
  assert.deepEqual(search("xxx"), []);
  const model = { name: "Model", id: "codex-123" };
  assert.deepEqual(
    filterChoices([model], "123", (m) => m.name + "\n" + m.id),
    [model],
  );
});
