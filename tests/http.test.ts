import assert from "node:assert/strict";
import test from "node:test";
import { readJson } from "../src/modules/CoreModule/server/http";

function post(body: BodyInit, type = "application/json") {
  return new Request("http://localhost/", {
    method: "POST",
    headers: { "Content-Type": type },
    body,
  });
}

test("JSON accepts media type parameters and rejects other formats", async () => {
  assert.deepEqual(
    await readJson(post("{}", "Application/JSON; charset=utf-8")),
    {},
  );
  await assert.rejects(readJson(post("{}", "application/jsonp")), {
    status: 415,
  });
});

test("JSON rejects malformed UTF-8 inside a string", async () => {
  const bytes = new TextEncoder().encode('{"x":"a"}');
  bytes[6] = 0xff;
  await assert.rejects(readJson(post(bytes)), { status: 400 });
});

test("JSON limits count bytes and preserve the workspace default", async () => {
  const body = JSON.stringify({ text: "č".repeat(16384) });
  const size = Buffer.byteLength(body);
  await assert.rejects(readJson(post(body), 32 * 1024), { status: 413 });
  assert.deepEqual(
    await readJson(post(body), size),
    await readJson(post(body)),
  );
  await assert.rejects(readJson(post(" ".repeat(512_000) + "{}")), {
    status: 413,
  });
});
