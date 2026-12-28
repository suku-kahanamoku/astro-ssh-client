import assert from "node:assert/strict";
import test from "node:test";
import { api } from "../src/modules/CoreModule/client/api";

test("Workspace requests work without AbortSignal.any or timeout", async (t) => {
  t.mock.method(AbortSignal, "any", () => assert.fail("unsupported any"));
  t.mock.method(AbortSignal, "timeout", () =>
    assert.fail("unsupported timeout"),
  );
  t.mock.method(globalThis, "fetch", async () => Response.json({ ok: true }));
  const { signal } = new AbortController();
  assert.deepEqual(await api("projects", undefined, signal), { ok: true });
  assert.deepEqual(await api("projects"), { ok: true });
});

test("Workspace requests honor cancellation and the 25 second timeout", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  t.mock.method(globalThis, "fetch", (_url: string, init: RequestInit) => {
    const signal = init.signal!;
    return new Promise((_resolve, reject) => {
      if (signal.aborted) reject(signal.reason);
      else signal.addEventListener("abort", () => reject(signal.reason));
    });
  });
  const controller = new AbortController();
  const request = () => api("projects", undefined, controller.signal);
  const pending = request();
  controller.abort();
  await assert.rejects(pending, { name: "AbortError" });
  await assert.rejects(request(), { name: "AbortError" });
  const slow = api("projects");
  t.mock.timers.tick(25000);
  await assert.rejects(slow, { name: "TimeoutError" });
});
