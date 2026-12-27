import type { AstroCookies } from "astro";
import { randomBytes } from "node:crypto";
import { config } from "./config";

const cookie = config.managed ? "__Host-workspace" : "workspace_local";
const lifetime = 12 * 60 * 60;
const settings = {
  path: "/",
  httpOnly: true,
  secure: config.managed,
  sameSite: "lax" as const,
};
type Session = { expires: number; peer: string; method: "password" | "google" };
const sessions = new Map<string, Session>();
const challengeCookie = cookie + "_nonce";
const challengeLifetime = 15 * 60;
const challenges = new Map<
  string,
  { expires: number; peer: string; browser: string }
>();
const id = () => randomBytes(32).toString("base64url");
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
  const key = cookies.get(cookie)?.value;
  const value = key && sessions.get(key);
  if (
    value &&
    (!config.managed || value.method === "google") &&
    value.expires > Date.now() &&
    value.peer === peer(request)
  )
    return value;
}
export function logout(cookies: AstroCookies) {
  sessions.delete(cookies.get(cookie)?.value ?? "");
  cookies.delete(cookie, settings);
}
export function login(
  cookies: AstroCookies,
  request: Request,
  method: Session["method"],
) {
  sessions.delete(cookies.get(cookie)?.value ?? "");
  prune(sessions, 128);
  const key = id();
  sessions.set(key, {
    method,
    expires: Date.now() + lifetime * 1000,
    peer: peer(request),
  });
  cookies.set(cookie, key, { ...settings, maxAge: lifetime });
}
export function issueChallenge(cookies: AstroCookies, request: Request) {
  prune(challenges, 1024);
  // One private browser cookie can back several independent Google popups.
  const existing = cookies.get(challengeCookie)?.value;
  const browser =
    existing && /^[A-Za-z0-9_-]{43}$/.test(existing) ? existing : id();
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
