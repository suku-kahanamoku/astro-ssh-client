import type { LoginPage } from "../contracts";
import { open } from "node:fs/promises";
import { isIP } from "node:net";
import { day, webLogins } from "../../AuthModule/server/audit";
import { cached } from "../../CoreModule/server/cache";
import { config } from "../../CoreModule/server/config";

type Login = ReturnType<typeof webLogins>[number];
type Ban = { time: number; blocked: boolean };
const ssh =
  /^(\S+) \S+ sshd(?:-session)?\[\d+\]: (?:message repeated (\d{1,6}) times: \[ )?(Accepted|Failed) \S+ for (?:invalid user )?(\S{1,128}) from (\S+) port \d+/;
const fail2ban =
  /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d,\d{3}) fail2ban\.actions\s+\[\d+\]:\s+NOTICE\s+\[sshd\] (?:Restore )?(Ban|Unban) (\S+)/;

export function parseSSH(
  line: string,
  since: number,
  rows: Map<string, Login>,
) {
  const match = ssh.exec(line);
  if (!match) return;
  const [, stamp, repeats, result, account, ip] = match;
  const time = Date.parse(stamp);
  if (!(time >= since) || !isIP(ip)) return;
  const key = ip + "/" + account;
  const row = rows.get(key) ?? {
    ip,
    account,
    method: "ssh",
    successes: 0,
    failures: 0,
    last: time,
  };
  row[result === "Accepted" ? "successes" : "failures"] += Number(repeats ?? 1);
  row.last = Math.max(row.last, time);
  rows.set(key, row);
}

export function parseBan(line: string, since: number, bans: Map<string, Ban>) {
  const match = fail2ban.exec(line);
  if (!match) return;
  const [, stamp, event, ip] = match;
  const time = Date.parse(stamp.replace(" ", "T").replace(",", "."));
  if (!(time >= since) || !isIP(ip) || (bans.get(ip)?.time ?? 0) > time) return;
  bans.set(ip, { time, blocked: event === "Ban" });
}

// Bound disk reads and process one chunk at a time, including yesterday's rotation.
async function readLog(
  path: string,
  since: number,
  consume: (line: string) => void,
) {
  let remaining = 12 * 1024 * 1024;
  for (const suffix of ["", ".1"]) {
    const file = await open(path + suffix, "r").catch(() => null);
    if (!file) return suffix ? "partial" : "unavailable";
    try {
      const { size } = await file.stat();
      const start = Math.max(0, size - remaining);
      let skip = start > 0;
      let first = Infinity;
      let tail = "";
      if (size) {
        const stream = file.createReadStream({
          start,
          end: size - 1,
          encoding: "utf8",
          autoClose: false,
        });
        for await (const chunk of stream) {
          const lines = (tail + chunk).split("\n");
          tail = lines.pop()!;
          for (const line of lines) {
            if (skip) {
              skip = false;
              continue;
            }
            if (first === Infinity) {
              const stamp =
                line[10] === " "
                  ? line.slice(0, 23).replace(" ", "T").replace(",", ".")
                  : line.split(" ", 1)[0];
              const time = Date.parse(stamp);
              if (Number.isFinite(time)) first = time;
            }
            consume(line);
          }
        }
      }
      if (first <= since) return "ok";
      remaining -= size;
      if (remaining <= 0) break;
    } catch {
      return "partial";
    } finally {
      await file.close();
    }
  }
  return "partial";
}

const history = cached(async () => {
  const time = Date.now();
  const since = time - day;
  const attempts = new Map<string, Login>();
  const bans = new Map<string, Ban>();
  const [sshLog, banLog] = config.managed
    ? await Promise.all([
        readLog("/var/log/auth.log", since, (line) =>
          parseSSH(line, since, attempts),
        ),
        readLog("/var/log/fail2ban.log", since, (line) =>
          parseBan(line, since, bans),
        ),
      ])
    : [null, null];
  const ips = new Set(Array.from(attempts.values(), (row) => row.ip));
  for (const [ip, ban] of bans) {
    if (!ips.has(ip))
      attempts.set(ip, {
        ip,
        method: "ssh",
        account: "",
        last: ban.time,
        successes: 0,
        failures: 0,
      });
  }
  const rows = [...webLogins(since), ...attempts.values()]
    .map((row) => ({
      ...row,
      ban: row.method === "ssh" ? bans.get(row.ip) : undefined,
    }))
    .sort((a, b) => b.last - a.last);
  return { time, sshLog, banLog, rows };
}, 30_000);

export async function loginPage(params: URLSearchParams): Promise<LoginPage> {
  const { rows, ...info } = await history.read();
  const search = (params.get("q") ?? "").trim().toLowerCase().slice(0, 254);
  const filter = params.get("filter");
  const matches = rows.filter((row) => {
    if (
      search &&
      !row.ip.toLowerCase().includes(search) &&
      !row.account.toLowerCase().includes(search)
    )
      return false;
    switch (filter) {
      case "web":
        return row.method !== "ssh";
      case "ssh":
        return row.method === "ssh";
      case "success":
        return row.successes > 0;
      case "failure":
        return row.failures > 0;
      case "ban":
        return !!row.ban;
      default:
        return true;
    }
  });
  if (params.get("sort") === "attempts")
    matches.sort(
      (a, b) => b.successes + b.failures - (a.successes + a.failures),
    );
  const limit = 12;
  const pages = Math.max(1, Math.ceil(matches.length / limit));
  const page = Math.min(
    pages,
    Math.max(1, Math.floor(Number(params.get("page"))) || 1),
  );
  return {
    ...info,
    page,
    pages,
    total: matches.length,
    successes: matches.reduce((sum, row) => sum + row.successes, 0),
    failures: matches.reduce((sum, row) => sum + row.failures, 0),
    addresses: new Set(matches.map((row) => row.ip).filter(Boolean)).size,
    rows: matches.slice((page - 1) * limit, page * limit),
  };
}
