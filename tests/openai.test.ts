import test from "node:test";
import assert from "node:assert/strict";
import { createCodexLogin } from "../src/modules/WorkspaceModule/server/openai";

const fake = {
  type: "chatgptDeviceCode",
  loginId: "test-1",
  userCode: "TEST-CODE",
  verificationUrl: "https://auth.openai.com/codex/device",
};

test("Codex owns the device login, reuses it across tabs, and confirms account persistence", async () => {
  const calls: string[] = [];
  let connected = false;
  const login = createCodexLogin(async (method, args) => {
    calls.push(method);
    if (method === "account/read")
      return {
        account: connected
          ? { type: "chatgpt", planType: "plus", email: "private" }
          : null,
      };
    assert.deepEqual(args, { type: "chatgptDeviceCode" });
    return { ...fake, accessToken: "hidden" };
  });
  assert.equal((await login.status()).state, "signedOut");
  const [one, two] = await Promise.all([login.begin(), login.begin()]);
  assert.deepEqual(one, two);
  assert.deepEqual(await login.begin(), {
    id: fake.loginId,
    url: fake.verificationUrl,
    code: fake.userCode,
  });
  assert.equal(calls.filter((s) => s === "account/login/start").length, 1);
  login.complete({ loginId: "another", success: true });
  assert.equal((await login.status(one.id)).state, "waiting");
  connected = true;
  login.complete({ loginId: one.id, success: true });
  assert.deepEqual(await login.status(one.id), {
    state: "connected",
    plan: "plus",
  });
  await assert.rejects(login.status("unknown"), { status: 410 });
});

test("Authentication rejects other hosts, unsupported flows and invalid codes", async () => {
  for (const bad of [
    { verificationUrl: "https://other.invalid/codex/device" },
    { type: "apiKey" },
    { userCode: "" },
  ]) {
    const login = createCodexLogin(async () => ({ ...fake, ...bad }));
    await assert.rejects(login.begin(), { status: 502 });
  }
});

test("Cancellation clears the device code and revokes the outstanding login in Codex", async () => {
  const calls: string[] = [];
  const login = createCodexLogin(async (method, p) => {
    calls.push(method);
    if (method === "account/login/cancel")
      assert.equal(p.loginId, fake.loginId);
    return fake;
  });
  const grant = await login.begin();
  await login.cancel();
  assert.deepEqual(calls, [
    "account/read",
    "account/login/start",
    "account/login/cancel",
  ]);
  await assert.rejects(login.status(grant.id), { status: 410 });
});

test("account/read recovers a successful first device grant after a lost completion notification", async () => {
  let ready = false;
  const login = createCodexLogin(async (method) =>
    method === "account/read"
      ? { account: ready ? { type: "chatgpt" } : null }
      : fake,
  );
  const { id } = await login.begin();
  assert.equal((await login.status(id)).state, "waiting");
  ready = true;
  assert.equal((await login.status(id)).state, "connected");
});
test("an existing account cannot confirm a replacement login", async () => {
  const login = createCodexLogin(async (method) =>
    method === "account/read" ? { account: { type: "chatgpt" } } : fake,
  );
  const { id } = await login.begin();
  assert.equal((await login.status(id)).state, "waiting");
});
