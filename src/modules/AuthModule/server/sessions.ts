import type { AstroCookies } from "astro";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stateDirectory } from "./access";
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

const sessionFile = () => join(stateDirectory(), "browser-sessions.json");
function readSessions(): Map<string, Session> {
  try {
    return new Map(JSON.parse(readFileSync(sessionFile(), "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return new Map();
    throw error;
  }
}

// Each mutation runs synchronously in the web process. Rename publishes a
// complete snapshot, so a restart never reads a partially written store.
function saveSessions(sessions: Map<string, Session>) {
  const path = sessionFile();
  const temp = path + "." + id();
  try {
    writeFileSync(temp, JSON.stringify([...sessions]), {
      mode: 0o600,
      flag: "wx",
    });
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}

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
  const value = key && readSessions().get(key);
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
    const sessions = readSessions();
    if (sessions.delete(key)) saveSessions(sessions);
  }
  cookies.delete(cookie, settings);
}
export function login(
  cookies: AstroCookies,
  request: Request,
  method: Session["method"],
) {
  const sessions = readSessions();
  const previous = cookieKey(cookies);
  if (previous) sessions.delete(previous);
  prune(sessions, 128);
  const token = id();
  sessions.set(sessionKey(token), {
    method,
    expires: Date.now() + lifetime * 1000,
    peer: peer(request),
    account: method === "google" ? googleAccount() : undefined,
  });
  saveSessions(sessions);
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
