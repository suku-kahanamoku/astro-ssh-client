import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPair, SignJWT, createLocalJWKSet, exportJWK } from "jose";
import type { AstroCookies, APIContext } from "astro";
import { GET as gate } from "../src/pages/api/gate";
import { config } from "../src/modules/CoreModule/server/config";
import { POST } from "../src/pages/api/login";
import {
  issueChallenge,
  consumeChallenge,
  login,
  session,
  logout,
} from "../src/modules/AuthModule/server/sessions";
import {
  authorizeGoogle,
  linkedAccount,
  verifyGoogle,
  googleLogin,
} from "../src/modules/AuthModule/server/google";
import {
  checkPassword,
  checkAccess,
  readCredentials,
} from "../src/modules/AuthModule/server/access";

function jar() {
  const values = new Map<string, string>();
  return {
    get: (name: string) =>
      values.has(name) ? { value: values.get(name) } : undefined,
    set: (name: string, value: string) => values.set(name, value),
    delete: (name: string) => values.delete(name),
  } as unknown as AstroCookies;
}
const request = new Request("http://localhost:4321/login", {
  headers: { "user-agent": "test" },
});
const loginState = mkdtempSync(join(tmpdir(), "workspace-session-tests-"));
process.env.XDG_STATE_HOME = loginState;
after(() => rmSync(loginState, { recursive: true, force: true }));

test("A Google session survives a process restart and logout revokes it on disk", () => {
  const cookies = jar();
  login(cookies, request, "google");
  const value = cookies.get(
    config.managed ? "__Host-workspace" : "workspace_local",
  )?.value;
  assert.ok(value);
  const checkInFreshProcess = (elapsed: number) => {
    const child = spawnSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        `import { readFileSync } from "node:fs";
      import { session } from "./src/modules/AuthModule/server/sessions.ts";
      const { token, now } = JSON.parse(readFileSync(0, "utf8"));
      Date.now = () => now;
      const cookies = { get: () => ({ value: token }) };
      const request = new Request("http://localhost:4321/login", {
        headers: { "user-agent": "test" },
      });
      console.log(session(cookies, request)?.method ?? "expired");`,
      ],
      {
        input: JSON.stringify({ token: value, now: Date.now() + elapsed }),
        encoding: "utf8",
      },
    );
    assert.equal(child.status, 0, child.stderr);
    return child.stdout.trim();
  };
  assert.equal(checkInFreshProcess(0), "google");
  assert.equal(checkInFreshProcess(12 * 60 * 60 * 1000), "expired");
  logout(cookies);
  assert.equal(checkInFreshProcess(0), "expired");
});
test("Browser login rotates sessions, binds the browser and invalidates cookies on logout", () => {
  const cookies = jar();
  login(cookies, request, "password");
  const first = structuredClone(session(cookies, request));
  assert.equal(first?.method, "password");
  assert.equal(session(cookies, new Request(request.url)), undefined);
  const snapshot = () => {
    const values = new Map<string, string>();
    const get = cookies.get;
    cookies.get = (name: string) => {
      const entry = get(name);
      if (entry) values.set(name, entry.value);
      return entry;
    };
    assert.ok(session(cookies, request));
    cookies.get = get;
    return {
      get: (name: string) => ({ value: values.get(name) }),
    } as unknown as AstroCookies;
  };
  const old = snapshot();
  login(cookies, request, "google");
  assert.equal(session(old, request), undefined);
  const current = snapshot();
  logout(cookies);
  assert.equal(session(current, request), undefined);
  assert.equal(session(cookies, request), undefined);
});
test("The managed gateway requires a Google session for every request", async (t) => {
  const before = config.managed;
  config.managed = true;
  t.after(() => {
    config.managed = before;
  });
  const cookies = jar();
  const status = async (req: Request = request) =>
    (await gate({ cookies, request: req } as APIContext)).status;
  const attempt = async (method: string) =>
    POST({
      cookies,
      request: new Request("http://localhost:4321/api/login", {
        method: "POST",
        headers: {
          origin: "http://localhost:4321",
          "content-type": "application/json",
          "user-agent": "test",
        },
        body: JSON.stringify({ method }),
      }),
    } as APIContext);
  assert.equal(await status(), 401);
  for (const method of ["password", "configure"])
    assert.equal((await attempt(method)).status, 403);
  login(cookies, request, "password");
  assert.equal(await status(), 401);
  login(cookies, request, "google");
  assert.equal(await status(), 204);
  assert.equal(await status(new Request(request.url)), 401);
  assert.equal((await attempt("logout")).status, 200);
  assert.equal(await status(), 401);
});
test("A Google challenge is single-use and bound to the browser", () => {
  const cookies = jar();
  const nonce = issueChallenge(cookies, request);
  assert.equal(consumeChallenge(jar(), request, nonce), undefined);
  assert.equal(
    consumeChallenge(cookies, new Request(request.url), nonce),
    undefined,
  );
  assert.equal(consumeChallenge(cookies, request, nonce), nonce);
  assert.equal(consumeChallenge(cookies, request, nonce), undefined);
});
test("Opening another login tab leaves both Google challenges usable exactly once", () => {
  const cookies = jar();
  const first = issueChallenge(cookies, request);
  const second = issueChallenge(cookies, request);
  assert.notEqual(first, second);
  assert.equal(consumeChallenge(cookies, request, undefined), undefined);
  assert.equal(consumeChallenge(cookies, request, first), first);
  assert.equal(consumeChallenge(cookies, request, first), undefined);
  assert.equal(consumeChallenge(cookies, request, second), second);
});
test("The login page remains usable after five minutes and rejects expired challenges", (t) => {
  const cookies = jar();
  const start = Date.now();
  const now = t.mock.method(Date, "now", () => start);
  const first = issueChallenge(cookies, request);
  const second = issueChallenge(cookies, request);
  now.mock.mockImplementation(() => start + 6 * 60000);
  assert.equal(consumeChallenge(cookies, request, first), first);
  now.mock.mockImplementation(() => start + 16 * 60000);
  assert.equal(consumeChallenge(cookies, request, second), undefined);
});
test("Authentication uses existing credentials and never registers a public Google visitor", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "workspace-login-"));
  const before = process.env.XDG_STATE_HOME;
  process.env.XDG_STATE_HOME = dir;
  t.after(() => {
    rmSync(dir, { recursive: true, force: true });
    if (before === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = before;
  });
  const encoded = readCredentials();
  const [username, password] = encoded.toString().split(":");
  assert.ok(checkPassword(username, password));
  assert.ok(checkAccess("Basic " + encoded.toString("base64")));
  assert.equal(checkPassword(username + ":", ""), false);
  assert.equal(checkPassword(username, password + "x"), false);
  await assert.rejects(googleLogin("untrusted", "nonce"), { status: 403 });
  const cookies = jar();
  const nonce = issueChallenge(cookies, request);
  const invalidGoogle = await POST({
    cookies,
    request: new Request("http://localhost:4321/api/login", {
      method: "POST",
      headers: {
        "user-agent": "test",
        origin: "http://localhost:4321",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        method: "google",
        nonce,
        email: "owner@example.org",
        passwordSession: true,
        credential: "untrusted",
      }),
    }),
  } as APIContext);
  assert.equal(invalidGoogle.status, 403);
  assert.equal(consumeChallenge(cookies, request, nonce), undefined);
  assert.equal(linkedAccount(), undefined);
  assert.equal(session(cookies, request), undefined);
});
test("Google verifies the issuer, audience, freshness, subject and nonce before linking", async () => {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const keys = createLocalJWKSet({
    keys: [{ ...(await exportJWK(publicKey)), kid: "fixture" }],
  });
  const issue = (claims: Record<string, unknown>) =>
    new SignJWT({
      iss: "https://accounts.google.com",
      aud: "test-client",
      sub: "owner",
      nonce: "challenge",
      email_verified: true,
      email: "Owner@Example.org",
      ...claims,
    })
      .setIssuedAt()
      .setExpirationTime("2m")
      .setProtectedHeader({ alg: "RS256", kid: "fixture" })
      .sign(privateKey);
  const verify = async (claims: Record<string, unknown>) =>
    verifyGoogle(await issue(claims), "test-client", "challenge", keys);
  const verified = await verify({});
  const email = "owner@example.org";
  assert.deepEqual(verified, { sub: "owner", email });
  authorizeGoogle(verified, undefined, email, false);
  authorizeGoogle(verified, { sub: "owner" }, email, false);
  authorizeGoogle(verified, { sub: "owner" }, "", false);
  authorizeGoogle(verified, undefined, "", true);
  assert.throws(() => authorizeGoogle(verified, undefined, "", false), {
    status: 403,
  });
  for (const claims of [
    { email: "visitor@example.org" },
    { email: undefined },
  ]) {
    const foreign = await verify(claims);
    assert.throws(() => authorizeGoogle(foreign, undefined, email, false), {
      status: 403,
    });
    assert.throws(() => authorizeGoogle(foreign, undefined, email, true), {
      status: 403,
    });
  }
  const different = await verify({ sub: "replacement" });
  assert.throws(
    () => authorizeGoogle(different, { sub: "owner" }, email, false),
    { status: 403 },
  );
  for (const bad of [
    { iss: "https://example.net" },
    { aud: "other-client" },
    { azp: "wrong" },
    { nonce: "other" },
    { email_verified: false },
    { sub: "" },
  ])
    await assert.rejects(verify(bad));
});

test("Open browser streams stop on the heartbeat after logout", async (t) => {
  const { events } = await import("../src/modules/CodexModule/server/events");
  const { timeouts } = await import("../shared/api/workspace");
  const { streamAccess } =
    await import("../src/modules/AuthModule/server/sessions");
  const cookies = jar();
  login(cookies, request, "google");
  const token = cookies.get("workspace_local")!.value;
  const snapshot = jar();
  snapshot.set("workspace_local", token);
  const authorized = streamAccess(snapshot, request);
  assert.equal(authorized(), true);
  t.mock.timers.enable({ apis: ["setInterval"] });
  const reader = events(
    new AbortController().signal,
    undefined,
    authorized,
  ).body!.getReader();
  assert.equal((await reader.read()).done, false);
  t.mock.timers.tick(timeouts.heartbeat);
  assert.equal((await reader.read()).done, false);
  logout(cookies);
  assert.equal(authorized(), false);
  t.mock.timers.tick(timeouts.heartbeat);
  assert.equal((await reader.read()).done, true);
});

test("Google sign-in can return only to the two fixed tool URLs", async () => {
  const { toolReturn } =
    await import("../src/modules/AuthModule/server/tool-return");
  for (const name of ["mailpit", "adminer"]) {
    const path = "/test/" + name + "/";
    assert.equal(toolReturn(path), "https://sorry-jako.eu" + path);
    assert.equal(toolReturn(path + "?next=other"), "");
  }
  for (const path of [null, "/ai", "//example.org", "/test/other/"])
    assert.equal(toolReturn(path), "");
});
