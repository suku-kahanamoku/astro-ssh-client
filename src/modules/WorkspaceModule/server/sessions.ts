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
const challenges = new Map<string, { expires: number; peer: string }>();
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
  challenges.delete(cookies.get(cookie + "_nonce")?.value ?? "");
  const nonce = id();
  challenges.set(nonce, { expires: Date.now() + 300000, peer: peer(request) });
  cookies.set(cookie + "_nonce", nonce, { ...settings, maxAge: 300 });
  return nonce;
}
export function consumeChallenge(cookies: AstroCookies, request: Request) {
  const key = cookies.get(cookie + "_nonce")?.value;
  if (!key) return;
  const challenge = challenges.get(key);
  challenges.delete(key);
  cookies.delete(cookie + "_nonce", settings);
  if (
    challenge &&
    challenge.expires > Date.now() &&
    challenge.peer === peer(request)
  )
    return key;
}
