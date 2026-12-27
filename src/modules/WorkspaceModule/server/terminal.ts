import WebSocket from "ws";
import { createConnection } from "node:net";
import { WorkspaceError } from "../contracts";
import { openCodeAddress, requestOpenCode } from "./connection";
import { workspace } from "./workspace";
import { config } from "./config";
import { dirname } from "node:path";

type Pty = { id: string; cwd: string; title: string; status: string };
type Listener = ReadableStreamDefaultController<Uint8Array>;
interface Terminal {
  pty: Pty;
  directory: string;
  socket: WebSocket;
  output: string;
  listeners: Set<Listener>;
}
const terminals = new Map<string, Promise<Terminal>>();
const encoder = new TextEncoder();
const frame = (kind: string, value: string) =>
  encoder.encode(`event: ${kind}\ndata: ${JSON.stringify(value)}\n\n`);
const unavailable = () =>
  new WorkspaceError(502, "Terminál projektu se nepodařilo připojit.");

async function connect(projectId: string): Promise<Terminal> {
  const project = await workspace.project(projectId);
  const title = `Workspace web shell: ${project.relative}`;
  const existing = (await requestOpenCode("/pty", project.directory)) as Pty[];
  const pty =
    existing.find(
      (p) =>
        p.cwd === project.directory &&
        p.title === title &&
        p.status === "running",
    ) ??
    ((await requestOpenCode("/pty", project.directory, "POST", {
      cwd: project.directory,
      title,
      command: "/bin/sh",
      args: [
        "-c",
        'exec /usr/bin/env -i HOME="$HOME" USER="$(id -un)" LOGNAME="$(id -un)" LANG=C.UTF-8 TERM=xterm-256color PATH="$1:$PATH" /bin/bash -l',
        "workspace-shell",
        config.host || config.executable === "opencode"
          ? "/usr/local/bin"
          : dirname(config.executable),
      ],
    })) as Pty);
  if (!/^pty_[A-Za-z0-9_-]{1,120}$/.test(pty.id)) throw unavailable();
  const path = `/pty/${pty.id}`;
  const { url, auth, socketPath } = await openCodeAddress(
    path + "/connect",
    project.directory,
  );
  url.protocol = "ws:";
  url.searchParams.set("cursor", "0");
  const socket = new WebSocket(url, {
    headers: { Authorization: auth },
    ...(socketPath && { createConnection: () => createConnection(socketPath) }),
    handshakeTimeout: 8000,
    maxPayload: 1024 * 1024,
  });
  const terminal: Terminal = {
    pty,
    directory: project.directory,
    socket,
    output: "",
    listeners: new Set(),
  };
  const publish = (kind: string, value: string) => {
    const data = frame(kind, value);
    for (const listener of terminal.listeners) {
      if ((listener.desiredSize ?? 0) <= 0) {
        listener.close();
        terminal.listeners.delete(listener);
      } else listener.enqueue(data);
    }
  };
  socket.on("message", (raw) => {
    const bytes = Buffer.isBuffer(raw)
      ? raw
      : Buffer.concat(
          Array.isArray(raw) ? raw : [Buffer.from(raw as ArrayBuffer)],
        );
    if (bytes[0] === 0) return; // OpenCode cursor metadata frame.
    const text = bytes.toString("utf8");
    terminal.output = (terminal.output + text).slice(-131072);
    publish("output", text);
  });
  socket.on("error", () => {});
  socket.once("close", () => {
    publish("disconnect", "Terminál byl odpojen.");
    for (const listener of terminal.listeners) listener.close();
    terminal.listeners.clear();
    const active = terminals.get(projectId);
    void active?.then(
      (value) => {
        if (value === terminal) terminals.delete(projectId);
      },
      () => {},
    );
  });
  await new Promise<void>((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", () => reject(unavailable()));
    socket.once("close", () => reject(unavailable()));
  });
  return terminal;
}

export function terminal(projectId: string) {
  if (!terminals.has(projectId)) {
    const pending = connect(projectId);
    terminals.set(projectId, pending);
    void pending.catch(() => {
      if (terminals.get(projectId) === pending) terminals.delete(projectId);
    });
  }
  return terminals.get(projectId)!;
}

export async function streamTerminal(
  projectId: string,
  id: string | null,
  signal: AbortSignal,
) {
  const t = await terminals.get(projectId);
  if (!t || id !== t.pty.id || t.socket.readyState !== WebSocket.OPEN)
    throw new WorkspaceError(409, "Připoj terminál znovu.");
  if (t.listeners.size >= 8)
    throw new WorkspaceError(
      429,
      "Terminál je otevřený v příliš mnoha oknech.",
    );
  let shutdown = () => {};
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  const body = new ReadableStream<Uint8Array>(
    {
      start(controller) {
        shutdown = () => {
          clearInterval(heartbeat);
          if (t.listeners.delete(controller)) {
            try {
              controller.close();
            } catch {
              /* stream already ended */
            }
          }
        };
        if (signal.aborted || t.socket.readyState !== WebSocket.OPEN) {
          controller.close();
          return;
        }
        t.listeners.add(controller);
        signal.addEventListener("abort", shutdown, { once: true });
        controller.enqueue(frame("ready", "Terminál je připojený."));
        if (t.output) controller.enqueue(frame("replay", t.output));
        controller.enqueue(frame("replay-done", ""));
        heartbeat = setInterval(() => {
          if (!t.listeners.has(controller)) {
            clearInterval(heartbeat);
            return;
          }
          if ((controller.desiredSize ?? 0) <= 0) {
            shutdown();
            return;
          }
          controller.enqueue(encoder.encode(": heartbeat\n\n"));
        }, 12_000);
        heartbeat.unref();
      },
      cancel() {
        clearInterval(heartbeat);
        signal.removeEventListener("abort", shutdown);
        shutdown();
      },
    },
    { highWaterMark: 128 },
  );
  return sse(body);
}

export const sse = (body: ReadableStream<Uint8Array>) =>
  new Response(body, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      "X-Accel-Buffering": "no",
    },
  });

export async function terminalAction(
  projectId: string,
  operation: string,
  data: Record<string, unknown>,
) {
  if (operation === "start") {
    const t = await terminal(projectId);
    return { id: t.pty.id };
  }
  const t = await terminals.get(projectId);
  if (!t || data.id !== t.pty.id || t.socket.readyState !== WebSocket.OPEN)
    throw new WorkspaceError(409, "Připoj terminál znovu.");
  if (operation === "input") {
    if (
      typeof data.input !== "string" ||
      !data.input.length ||
      data.input.length > 65536
    )
      throw new WorkspaceError(400, "Neplatný vstup terminálu.");
    if (t.socket.bufferedAmount > 524288)
      throw new WorkspaceError(429, "Terminál nestíhá zpracovávat vstup.");
    const input = data.input;
    await new Promise<void>((resolve, reject) =>
      t.socket.send(input, (error) =>
        error ? reject(unavailable()) : resolve(),
      ),
    );
  } else if (operation === "resize") {
    const { rows, cols } = data;
    if (
      typeof rows !== "number" ||
      typeof cols !== "number" ||
      !Number.isInteger(rows) ||
      !Number.isInteger(cols) ||
      rows < 2 ||
      rows > 400 ||
      cols < 2 ||
      cols > 500
    )
      throw new WorkspaceError(400, "Neplatná velikost terminálu.");
    await requestOpenCode(`/pty/${t.pty.id}`, t.directory, "PUT", {
      size: { rows, cols },
    });
  } else if (operation === "close") {
    await requestOpenCode(`/pty/${t.pty.id}`, t.directory, "DELETE");
    t.socket.close();
    terminals.delete(projectId);
  } else throw new WorkspaceError(404, "Operace neexistuje.");
  return { ok: true };
}
