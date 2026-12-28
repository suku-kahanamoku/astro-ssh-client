import type { AstroCookies } from "astro";
import { createHash, randomBytes } from "node:crypto";
import { database, transaction } from "../../CoreModule/server/database";
import { checkAccess, stateDirectory } from "./access";
import { config } from "../../CoreModule/server/config";
import { linkedAccount, ownerEmail } from "./google";

const cookie = config.managed ? "__Host-workspace" : "workspace_local";
const lifetime = 12 * 60 * 60;
const settings = {
  path: "/",
  httpOnly: true,
  secure: config.managed,
  sameSite: "lax" as const,
};
type Session = {
  expires: number;
  peer: string;
  method: "password" | "google";
  account?: string;
};
const challengeCookie = cookie + "_nonce";
const challengeLifetime = 15 * 60;
const challenges = new Map<
  string,
  { expires: number; peer: string; browser: string }
>();
const id = () => randomBytes(32).toString("base64url");
const validId = /^[A-Za-z0-9_-]{43}$/;

function sessionKey(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

function cookieKey(cookies: AstroCookies) {
  const token = cookies.get(cookie)?.value;
  if (token && validId.test(token)) return sessionKey(token);
}

const store = () => database(stateDirectory());
function googleAccount() {
  const linked = linkedAccount();
  return JSON.stringify([ownerEmail(), linked?.clientId, linked?.sub]);
}

function prune(map: Map<string, { expires: number }>, limit: number) {
  for (const [key, item] of map)
    if (item.expires <= Date.now()) map.delete(key);
  while (map.size >= limit) map.delete(map.keys().next().value!);
}
function peer(request: Request) {
  return [
    request.headers.get("x-workspace-peer"),
    request.headers.get("user-agent"),
  ].join("|");
}
export function session(cookies: AstroCookies, request: Request) {
  const key = cookieKey(cookies);
  if (!key) return;
  const row = store()
    .prepare("SELECT data FROM browser WHERE key=? AND expires>?")
    .get(key, Date.now());
  const value: Session | undefined = row
    ? JSON.parse(String(row.data))
    : undefined;
  if (
    value &&
    (!config.managed || value.method === "google") &&
    value.expires > Date.now() &&
    value.peer === peer(request) &&
    (value.method !== "google" || value.account === googleAccount())
  )
    return value;
}
export function logout(cookies: AstroCookies) {
  const key = cookieKey(cookies);
  if (key) {
    store().prepare("DELETE FROM browser WHERE key=?").run(key);
  }
  cookies.delete(cookie, settings);
}
export function login(
  cookies: AstroCookies,
  request: Request,
  method: Session["method"],
) {
  const db = store();
  const previous = cookieKey(cookies);

  const token = id();
  const value: Session = {
    method,
    expires: Date.now() + lifetime * 1000,
    peer: peer(request),
    account: method === "google" ? googleAccount() : undefined,
  };
  transaction(db, () => {
    db.prepare("DELETE FROM browser WHERE expires<=? OR key=?").run(
      Date.now(),
      previous ?? "",
    );
    db.exec(
      "DELETE FROM browser WHERE key IN (SELECT key FROM browser ORDER BY expires DESC, rowid DESC LIMIT -1 OFFSET 127)",
    );
    db.prepare("INSERT INTO browser VALUES (?,?,?)").run(
      sessionKey(token),
      value.expires,
      JSON.stringify(value),
    );
  });
  cookies.set(cookie, token, { ...settings, maxAge: lifetime });
}
export function issueChallenge(cookies: AstroCookies, request: Request) {
  prune(challenges, 1024);
  // One private browser cookie can back several independent Google popups.
  const existing = cookies.get(challengeCookie)?.value;
  const browser = existing && validId.test(existing) ? existing : id();
  const nonce = id();
  challenges.set(nonce, {
    expires: Date.now() + challengeLifetime * 1000,
    peer: peer(request),
    browser,
  });
  cookies.set(challengeCookie, browser, {
    ...settings,
    maxAge: challengeLifetime,
  });
  return nonce;
}

export function consumeChallenge(
  cookies: AstroCookies,
  request: Request,
  nonce: unknown,
) {
  if (typeof nonce !== "string" || nonce.length !== 43) return;
  const challenge = challenges.get(nonce);
  if (
    !challenge ||
    challenge.browser !== cookies.get(challengeCookie)?.value ||
    challenge.peer !== peer(request) ||
    challenge.expires <= Date.now()
  )
    return;
  challenges.delete(nonce);
  return nonce;
}

// Native clients authenticate with a header instead of a browser session.
export function streamAccess(cookies: AstroCookies, request: Request) {
  const native =
    !config.managed &&
    !request.headers.has("sec-fetch-site") &&
    request.headers.has("authorization");
  return () => {
    try {
      return (
        (native && checkAccess(request.headers.get("authorization"))) ||
        !!session(cookies, request)
      );
    } catch {
      return false;
    }
  };
}
