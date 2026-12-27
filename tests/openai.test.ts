import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { createOpenAILogin } from "../src/modules/WorkspaceModule/server/openai";

const modes = {
  openai: [
    { type: "oauth", label: "ChatGPT (browser)" },
    { type: "api", label: "API key" },
    { type: "oauth", label: "ChatGPT Pro/Plus (headless)" },
  ],
};
const grant = {
  method: "auto",
  url: "https://auth.openai.com/codex/device",
  instructions: "Enter code: TEST-ONLY",
  access: "dummy-access",
  refresh: "dummy-refresh",
};

test("only OpenCode receives the callback and secrets, with a single pending headless login", async () => {
  const calls: [string, number | undefined][] = [];
  const callback = Promise.withResolvers<Response>();
  const login = createOpenAILogin(async (path, method, signal) => {
    assert.ok(signal instanceof AbortSignal);
    calls.push([path, method]);
    if (path === "/provider/auth") return Response.json(modes);
    if (path.endsWith("/authorize")) return Response.json(grant);
    return callback.promise;
  });
  const start = login.begin();
  const concurrent = login.begin();
  const challenge = await start;
  assert.deepEqual(await concurrent, challenge);
  assert.deepEqual(await login.begin(), challenge);
  assert.deepEqual(challenge, {
    code: "TEST-ONLY",
    url: grant.url,
    id: challenge.id,
  });
  assert.deepEqual(calls, [
    ["/provider/auth", undefined],
    ["/provider/openai/oauth/authorize", 2],
    ["/provider/openai/oauth/callback", 2],
  ]);
  assert.throws(() => login.status(undefined), { status: 410 });
  assert.throws(() => login.status("other"), { status: 410 });
  assert.deepEqual(login.status(challenge.id), { state: "waiting" });
  callback.resolve(Response.json(true));
  await setImmediate();
  assert.deepEqual(login.status(challenge.id), { state: "connected" });
});

test("reject unexpected login origins and provider responses without returning their content", async () => {
  for (const bad of [
    { url: grant.url + ".example" },
    { url: "http://auth.openai.com/codex/device" },
    { method: "code" },
    { instructions: "missing" },
  ]) {
    const login = createOpenAILogin(async (path) => {
      if (path === "/provider/auth") return Response.json(modes);
      return Response.json({ ...grant, ...bad });
    });
    await assert.rejects(login.begin(), { status: 502 });
  }
  const missing = createOpenAILogin(async () =>
    Response.json({ openai: [{ type: "api", label: "headless" }] }),
  );
  await assert.rejects(missing.begin(), { status: 502 });
});

test("a failed OpenAI login can be retried, with no upstream error body in the result", async () => {
  const login = createOpenAILogin(async (path) => {
    if (path === "/provider/auth") return Response.json(modes);
    if (path.endsWith("/authorize")) return Response.json(grant);
    return new Response("sensitive provider error", { status: 401 });
  });
  const first = await login.begin();
  await setImmediate();
  assert.deepEqual(login.status(first.id), { state: "failed" });
  const second = await login.begin();
  assert.notEqual(first.id, second.id);
  assert.throws(() => login.status(first.id), { status: 410 });
});
