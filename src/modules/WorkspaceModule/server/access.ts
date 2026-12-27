import { randomBytes, timingSafeEqual } from "node:crypto";
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export function stateDirectory() {
  const directory = join(
    process.env.XDG_STATE_HOME || join(homedir(), ".local", "state"),
    "astro-ssh-client",
  );
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  return directory;
}

let credentials: Buffer | undefined;
export function readCredentials() {
  if (credentials) return credentials;
  const path = join(stateDirectory(), "workspace-access.txt");
  try {
    writeFileSync(
      path,
      `Uživatel: workspace\nHeslo: ${randomBytes(24).toString("hex")}\n`,
      { flag: "wx", mode: 0o600 },
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
  }
  const stat = lstatSync(path);
  if (!stat.isFile() || (stat.mode & 0o077) !== 0)
    throw new Error(
      "workspace-access.txt musí být běžný soubor s oprávněním 600.",
    );
  const config = readFileSync(path, "utf8");
  const username = /^Uživatel: ([A-Za-z0-9_.-]{1,64})\r?$/m.exec(config)?.[1];
  const password = /^Heslo: ([^\r\n]+)\r?$/m.exec(config)?.[1];
  if (!username || !password || Buffer.byteLength(password) > 128)
    throw new Error("Neplatný formát workspace-access.txt.");
  credentials = Buffer.from(`${username}:${password}`);
  return credentials;
}
export function checkAccess(header: string | null) {
  if (!header?.startsWith("Basic ") || header.length > 272) return false;
  return matches(Buffer.from(header.slice(6), "base64"));
}
export function checkPassword(username: unknown, password: unknown) {
  if (
    typeof username !== "string" ||
    typeof password !== "string" ||
    !/^[A-Za-z0-9_.-]{1,64}$/.test(username) ||
    Buffer.byteLength(password) > 128
  )
    return false;
  return matches(Buffer.from(username + ":" + password));
}
function matches(supplied: Buffer) {
  const expected = readCredentials();
  return (
    supplied.length === expected.length && timingSafeEqual(expected, supplied)
  );
}
