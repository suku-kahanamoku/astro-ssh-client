import { isIP } from "node:net";
import { config } from "../../CoreModule/server/config";
import { database, transaction } from "../../CoreModule/server/database";
import { stateDirectory } from "./access";

export const day = 86_400_000;
export type Attempt = {
  method: "google" | "password";
  account: string;
  success: boolean;
};

export function recordAttempt(
  request: Request,
  address: string,
  attempt: Attempt,
) {
  try {
    // Managed nginx overwrites this header. Direct clients cannot assert their IP.
    const peer = config.managed
      ? request.headers.get("x-workspace-peer")
      : address;
    const ip = peer && isIP(peer) ? peer : "";
    const db = database(stateDirectory());
    const time = Date.now();
    transaction(db, () => {
      db.prepare("DELETE FROM login_attempts WHERE time < ?").run(time - day);
      db.prepare("INSERT INTO login_attempts VALUES (?,?,?,?,?)").run(
        time,
        ip,
        attempt.account.slice(0, 254),
        attempt.method,
        Number(attempt.success),
      );
      db.exec(`DELETE FROM login_attempts WHERE rowid <=
        (SELECT rowid FROM login_attempts ORDER BY rowid DESC LIMIT 1 OFFSET 10000)`);
    });
  } catch {
    // Never log a request body or change the result of authentication.
    console.warn("Záznam přihlášení nelze uložit.");
  }
}

export function webLogins(since: number) {
  return database(stateDirectory())
    .prepare(
      `
    SELECT ip, account, method, SUM(success) AS successes,
      COUNT(*) - SUM(success) AS failures, MAX(time) AS last
    FROM login_attempts WHERE time >= ? GROUP BY ip, account, method
  `,
    )
    .all(since)
    .map((row) => ({
      ip: String(row.ip),
      account: String(row.account),
      method: String(row.method),
      successes: Number(row.successes),
      failures: Number(row.failures),
      last: Number(row.last),
    }));
}
