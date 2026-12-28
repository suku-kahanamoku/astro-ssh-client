import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { config } from "../src/modules/CoreModule/server/config";
import { closeDatabase } from "../src/modules/CoreModule/server/database";
import { stateDirectory } from "../src/modules/AuthModule/server/access";
import {
  recordAttempt,
  webLogins,
} from "../src/modules/AuthModule/server/audit";
import {
  cpuCounters,
  taskCounters,
} from "../src/modules/ServerModule/server/resources";
import {
  loginPage,
  parseBan,
  parseSSH,
} from "../src/modules/ServerModule/server/logins";

test("CPU totals exclude guest duplicates and process counters handle parentheses in names", () => {
  assert.deepEqual(
    cpuCounters("cpu  10 5 4 100 8 1 2 3 10 5\ncpu0 12\ncpu1 10\n"),
    { total: 133, idle: 108, cores: 2 },
  );
  assert.deepEqual(
    taskCounters(
      "71 (a ) b) R 4 5 6 7 8 9 10 11 12 13 61 39 16 17 18 19 20 21 51 23",
    ),
    { name: "a ) b", ticks: 100, start: "51" },
  );
});

test("SSH counts actual outcomes once, including repeated messages, IPv6 and invalid users", () => {
  const rows = new Map();
  const stamp = "2026-10-10T12:00:00.000+02:00";
  const since = Date.parse(stamp);
  const event = (message: string) =>
    parseSSH(stamp + " host sshd[51]: " + message, since, rows);
  const failed =
    "Failed password for invalid user admin from 2001:db8::1 port 41000 ssh2";
  event(failed);
  event("message repeated 2 times: [ " + failed + "]");
  event("Accepted publickey for admin from 2001:db8::1 port 41001 ssh2: key");
  event("Invalid user admin from 2001:db8::1 port 41000");
  event("Failed password for user from example.org port 41000");
  parseSSH(stamp + " host sshd[51]: " + failed, since + 1, rows);
  assert.deepEqual(
    [...rows.values()],
    [
      {
        account: "admin",
        method: "ssh",
        ip: "2001:db8::1",
        last: since,
        successes: 1,
        failures: 3,
      },
    ],
  );
});

test("Fail2ban reports the latest SSH action even when rotated files are read last", () => {
  const bans = new Map();
  const line = (hour: string, action: string, jail = "sshd") =>
    parseBan(
      `2026-10-10 ${hour}:00:00,000 fail2ban.actions        [123]: NOTICE  [${jail}] ${action} 192.0.2.1`,
      0,
      bans,
    );
  line("11", "Restore Ban");
  assert.equal(bans.get("192.0.2.1").blocked, true);
  line("12", "Unban");
  line("10", "Ban");
  line("13", "Ban", "nginx");
  assert.equal(bans.get("192.0.2.1").blocked, false);
});

test("Web audit uses trusted addresses, survives reopening and supports pagination and search", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "server-test-"));
  const old = process.env.XDG_STATE_HOME;
  const managed = config.managed;
  process.env.XDG_STATE_HOME = dir;
  t.after(() => {
    config.managed = managed;
    closeDatabase(stateDirectory());
    if (old === undefined) delete process.env.XDG_STATE_HOME;
    else process.env.XDG_STATE_HOME = old;
    rmSync(dir, { recursive: true, force: true });
  });
  const request = new Request("http://localhost/api/login", {
    headers: {
      "x-workspace-peer": "192.0.2.10",
      "x-forwarded-for": "192.0.2.11",
    },
  });
  const attempt = {
    method: "google" as const,
    account: "test@example.org",
    success: true,
  };
  config.managed = true;
  recordAttempt(request, "127.0.0.1", attempt);
  recordAttempt(request, "127.0.0.1", { ...attempt, success: false });
  config.managed = false;
  for (let i = 0; i < 12; i++)
    recordAttempt(request, "127.0.0.1", {
      method: "password",
      account: "local" + i,
      success: false,
    });
  closeDatabase(stateDirectory());
  const rows = webLogins(0);
  assert.equal(rows.filter((row) => row.ip === "127.0.0.1").length, 12);
  const last = await loginPage(new URLSearchParams("page=200"));
  assert.equal(last.pages, 2);
  assert.equal(last.addresses, 2);
  assert.equal(last.successes, 1);
  assert.equal(last.failures, 13);
  const ranked = await loginPage(new URLSearchParams("sort=attempts"));
  assert.equal(ranked.rows[0].ip, "192.0.2.10");
  assert.equal(last.rows.length, 1);
  const match = await loginPage(
    new URLSearchParams("q=EXAMPLE&filter=success"),
  );
  assert.equal(match.total, 1);
  assert.equal(match.rows[0].ip, "192.0.2.10");
  assert.equal(match.rows[0].successes, 1);
  assert.equal(match.rows[0].failures, 1);
});

test("Loopback requests keep their exact origin when Astro normalizes the URL", async () => {
  const { checkLocalRequest } =
    await import("../src/modules/CoreModule/server/http");
  function check(host: string, origin: string) {
    checkLocalRequest(
      new Request("http://localhost:4321/api/login", {
        method: "POST",
        headers: { host, origin },
      }),
    );
  }
  check("127.0.0.1:4321", "http://127.0.0.1:4321");
  assert.throws(() => check("127.0.0.1:4321", "http://localhost:4321"), {
    status: 403,
  });
  assert.throws(() => check("127.0.0.1:9999", "http://127.0.0.1:9999"), {
    status: 403,
  });
  assert.throws(() => check("other.example", "http://other.example"), {
    status: 403,
  });
});
