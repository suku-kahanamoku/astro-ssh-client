import {
  createLocalJWKSet,
  createRemoteJWKSet,
  jwtVerify,
  type JWTVerifyGetKey,
} from "jose";
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { WorkspaceError } from "../contracts";
import { stateDirectory } from "./access";
import { config } from "./config";

const jwksUrl = new URL("https://www.googleapis.com/oauth2/v3/certs");
const remote = createRemoteJWKSet(jwksUrl);
const identityFile = () => join(stateDirectory(), "google.json");

export function linkedAccount(): { clientId: string; sub: string } | undefined {
  try {
    const value = JSON.parse(readFileSync(identityFile(), "utf8"));
    if (
      !validClient(value.clientId) ||
      typeof value.sub !== "string" ||
      !value.sub
    )
      throw new Error("Neplatný účet Google.");
    return value;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
    throw e;
  }
}
export function validClient(id: unknown): id is string {
  return (
    typeof id === "string" &&
    /^\d{3,32}-[a-z0-9]{5,128}\.apps\.googleusercontent\.com$/.test(id)
  );
}

const clientFile = () => join(stateDirectory(), "google-client.txt");

export function configuredClient() {
  const preferred = process.env.GOOGLE_CLIENT_ID;
  if (validClient(preferred)) return preferred;
  try {
    const saved = readFileSync(clientFile(), "utf8").trim();
    if (validClient(saved)) return saved;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  return "";
}

export function configureClient(clientId: unknown) {
  if (!validClient(clientId) || linkedAccount() || configuredClient())
    throw new WorkspaceError(400, "Neplatné ID nebo již propojený účet.");
  writeFileSync(clientFile(), clientId, { flag: "wx", mode: 0o600 });
}

function keys() {
  if (!config.managed) return remote;
  // The console service has loopback-only networking. A timer refreshes public Google keys.
  const path = "/run/astro-ssh-google/jwks.json";
  if (Date.now() - statSync(path).mtimeMs > 6 * 3600000)
    throw new Error("Platnost klíčů vypršela.");
  return createLocalJWKSet(JSON.parse(readFileSync(path, "utf8")));
}

export async function verifyGoogle(
  token: string,
  clientId: string,
  nonce: string,
  resolve: JWTVerifyGetKey = keys(),
) {
  const { payload } = await jwtVerify(token, resolve, {
    algorithms: ["RS256"],
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: clientId,
    requiredClaims: ["exp", "iat", "sub", "nonce"],
    maxTokenAge: "5m",
    clockTolerance: 15,
  });
  if (
    payload.aud !== clientId ||
    (payload.azp && payload.azp !== clientId) ||
    payload.nonce !== nonce ||
    !payload.sub ||
    typeof payload.sub !== "string" ||
    payload.email_verified !== true
  )
    throw new Error("Neplatná identita.");
  return payload.sub;
}

export async function googleLogin(
  credential: unknown,
  nonce: string | undefined,
  setupClient?: unknown,
) {
  const account = linkedAccount();
  const clientId = account?.clientId ?? configuredClient();

  if (
    !nonce ||
    typeof credential !== "string" ||
    credential.length > 8192 ||
    !validClient(clientId) ||
    (account && setupClient !== undefined) ||
    (!account && clientId !== setupClient)
  )
    throw new WorkspaceError(403, "Otevři přihlášení znovu a ověř účet.");
  let sub;
  try {
    sub = await verifyGoogle(credential, clientId, nonce);
  } catch {
    throw new WorkspaceError(
      403,
      "Google přihlášení se nepodařilo ověřit. Zkus to znovu.",
    );
  }
  if (account) {
    if (account.sub !== sub)
      throw new WorkspaceError(
        403,
        "Tento účet Google nemá přístup ke konzoli.",
      );
  } else {
    writeFileSync(identityFile(), JSON.stringify({ clientId, sub }), {
      mode: 0o600,
      flag: "wx",
    });
  }
}
