import { execFile, spawn } from "node:child_process";
import { createConnection } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { config } from "./config";
import { localProjects } from "./projects";
import { serve, type Connection } from "./opencode";
import { request as httpRequest } from "node:http";
import { Readable } from "node:stream";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";
import { discoverProjects, WorkspaceError } from "../contracts";

const run = promisify(execFile);
const ssh = [
  "-o",
  "BatchMode=yes",
  "-o",
  "StrictHostKeyChecking=yes",
  "-o",
  "ConnectTimeout=6",
  "-o",
  "ForwardAgent=no",
];
const { host, root } = config;
const credentialCommand = `set -eu; . /etc/opencode-workspace.env; printf '%s\\n%s\\n' "$OPENCODE_SERVER_USERNAME" "$OPENCODE_SERVER_PASSWORD"`;
const remote = (host: string, command: string) =>
  run("ssh", [...ssh, host, command], {
    timeout: 8500,
    maxBuffer: 256_000,
  }).then((r) => r.stdout);

let projectCache: ReturnType<typeof fetchProjects> | undefined;
async function fetchProjects() {
  try {
    const paths = host ? await remoteProjects(host) : await localProjects(root);
    return discoverProjects(root, paths);
  } catch {
    if (host)
      throw new WorkspaceError(
        502,
        "Ověř přístup přes SSH a vzdálený WORKSPACE_PATH.",
      );
    throw new WorkspaceError(
      502,
      "Projekty nelze načíst. Ověř WORKSPACE_PATH a přístup k adresáři.",
    );
  }
}

async function remoteProjects(host: string) {
  const quoted = "'" + root.replaceAll("'", "'\\''") + "'";
  const paths = await remote(
    host,
    "find " +
      quoted +
      " -maxdepth 5 \\( -name node_modules -o -name vendor -o -name .cache -o -name graphify-out \\) -prune -o -name .git -print0 -prune",
  );
  return paths.split("\0").filter(Boolean).map(dirname);
}
export function projects() {
  if (!projectCache) {
    const p = fetchProjects();
    projectCache = p;
    void p
      .finally(() => {
        const timer = setTimeout(() => {
          if (projectCache === p) projectCache = undefined;
        }, 8000);
        timer.unref();
      })
      .catch(() => {});
  }
  return projectCache;
}

let connecting: Promise<Connection> | undefined;
function socketReady(path: string) {
  return new Promise<boolean>((resolve) => {
    const c = createConnection(path);
    const finish = (ok: boolean) => {
      c.destroy();
      resolve(ok);
    };
    c.setTimeout(200)
      .once("timeout", () => finish(false))
      .once("error", () => finish(false))
      .once("connect", () => finish(true));
  });
}
async function connect(): Promise<Connection> {
  if (!host && !config.managed)
    return serve(config, () => {
      connecting = undefined;
    });
  const [username, password] = !host
    ? [
        process.env.OPENCODE_SERVER_USERNAME,
        process.env.OPENCODE_SERVER_PASSWORD,
      ]
    : (await remote(host, credentialCommand)).trimEnd().split("\n");
  if (!username || !password || username.includes(":"))
    throw new Error("OpenCode credentials missing");
  const base = new URL("http://127.0.0.1:4096");
  const auth = `Basic ${Buffer.from(username + ":" + password).toString("base64")}`;
  if (!host) return { base, auth };
  const directory = mkdtempSync(join(tmpdir(), "workspace-oc-"));
  const socketPath = join(directory, "api.sock");
  const child = spawn(
    "ssh",
    [
      ...ssh,
      "-o",
      "ExitOnForwardFailure=yes",
      "-o",
      "ServerAliveInterval=15",
      "-o",
      "ServerAliveCountMax=2",
      "-NT",
      "-L",
      `${socketPath}:127.0.0.1:4096`,
      host,
    ],
    { stdio: "ignore" },
  );
  let dead = false;
  const clean = () => rmSync(directory, { recursive: true, force: true });
  const stop = () => {
    child.kill();
    clean();
  };
  process.once("exit", stop);
  const onEnd = () => {
    dead = true;
    connecting = undefined;
    process.off("exit", stop);
    clean();
  };
  child.once("error", onEnd);
  child.once("exit", onEnd);
  for (let n = 0; n < 76 && !dead; n++) {
    if ((await socketReady(socketPath)) && !dead)
      return { base, auth, socketPath };
    await wait(90);
  }
  stop();
  throw new WorkspaceError(502, "Nepodařilo se otevřít SSH tunel k OpenCode.");
}
export function connection() {
  if (!connecting) {
    const p = connect();
    connecting = p;
    void p.catch(() => {
      if (connecting === p) connecting = undefined;
    });
  }
  return connecting;
}

export async function openCodeAddress(path: string, directory?: string) {
  if (!path.startsWith("/") || path.startsWith("//"))
    throw new Error("Invalid internal path");
  const { base, auth, socketPath } = await connection();
  const url = new URL(path, base);
  if (directory) url.searchParams.set("directory", directory);
  return { url, auth, socketPath };
}
export async function fetchOpenCode(
  path: string,
  directory?: string,
  method = "GET",
  payload?: unknown,
  signal = AbortSignal.timeout(12_000),
): Promise<Response> {
  const { url, auth, socketPath } = await openCodeAddress(path, directory);
  const body = payload === undefined ? undefined : JSON.stringify(payload);
  return new Promise((resolve, reject) => {
    const request = httpRequest(
      {
        ...(socketPath
          ? { socketPath }
          : { hostname: url.hostname, port: url.port }),
        path: url.pathname + url.search,
        method,
        signal,
        headers: {
          Host: url.host,
          Authorization: auth,
          ...(body === undefined
            ? {}
            : {
                "Content-Type": "application/json",
                "Content-Length": Buffer.byteLength(body),
              }),
        },
      },
      (response) => {
        const status = response.statusCode ?? 502;
        const headers = new Headers();
        for (const [k, v] of Object.entries(response.headers))
          if (typeof v === "string") headers.set(k, v);
        if ([204, 304].includes(status)) {
          response.resume();
          resolve(new Response(null, { status, headers }));
          return;
        }
        resolve(
          new Response(Readable.toWeb(response) as ReadableStream<Uint8Array>, {
            status,
            headers,
          }),
        );
      },
    );
    request.on("error", reject);
    request.end(body);
  });
}
export async function requestOpenCode(
  path: string,
  directory?: string,
  method = "GET",
  payload?: unknown,
) {
  const response = await fetchOpenCode(path, directory, method, payload);
  if (!response.ok)
    throw new WorkspaceError(
      response.status === 404 ? 404 : 502,
      response.status === 404
        ? "Položka už v OpenCode není."
        : "OpenCode požadavek nepřijal.",
    );
  if (response.status === 204) return;
  return response.json() as Promise<unknown>;
}
