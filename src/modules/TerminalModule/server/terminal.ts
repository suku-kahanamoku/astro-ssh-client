import { timeouts } from "../../../../shared/api/workspace";
import { sse } from "../../CoreModule/server/http";
import { randomUUID } from "node:crypto";
import { StringDecoder } from "node:string_decoder";
import { WorkspaceError } from "../../CoreModule/contracts";
import { workspace } from "../../SessionModule/server/workspace";
import { codex, updates, type Fields } from "../../CodexModule/server/codex";

type Listener = ReadableStreamDefaultController<Uint8Array>;

interface Terminal {
  id: string;
  open: boolean;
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
  const t: Terminal = {
    id: "pty_" + randomUUID(),
    open: true,
    output: "",
    listeners: new Set(),
  };
  const decoder = new StringDecoder("utf8");
  const publish = (kind: string, value: string) => {
    const data = frame(kind, value);
    for (const listener of t.listeners) {
      if ((listener.desiredSize ?? 0) <= 0) {
        listener.close();
        t.listeners.delete(listener);
      } else listener.enqueue(data);
    }
  };
  const output = (params: Fields) => {
    if (params.processId !== t.id) return;
    const text = decoder.write(Buffer.from(params.deltaBase64, "base64"));
    t.output = (t.output + text).slice(-131072);
    publish("output", text);
  };
  const cleanup = () => {
    t.open = false;
    updates.off("command/exec/outputDelta", output);
    publish("disconnect", "Terminál byl odpojen.");
    for (const listener of t.listeners) listener.close();
    t.listeners.clear();
    void terminals.get(projectId)?.then(
      (found) => {
        if (found === t) terminals.delete(projectId);
      },
      () => {},
    );
  };
  updates.on("command/exec/outputDelta", output);
  // The owner-operated terminal is separate from the model's workspace sandbox.
  const running = codex.call(
    "command/exec",
    {
      processId: t.id,
      command: ["/bin/bash", "-il"],
      cwd: project.directory,
      tty: true,
      streamStdin: true,
      streamStdoutStderr: true,
      disableTimeout: true,
      disableOutputCap: true,
      size: { rows: 30, cols: 100 },
      env: { TERM: "xterm-256color", LANG: "C.UTF-8" },
      sandboxPolicy: { type: "dangerFullAccess" },
    },
    0,
  );
  void running.then(cleanup, cleanup);
  await Promise.race([
    running.then(
      () => {
        throw unavailable();
      },
      () => {
        throw unavailable();
      },
    ),
    new Promise((resolve) => setTimeout(resolve, 200)),
  ]);
  return t;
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
  authorized: () => boolean,
) {
  const t = await terminals.get(projectId);
  if (!t || id !== t.id || !t.open)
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
          signal.removeEventListener("abort", shutdown);
          clearInterval(heartbeat);
          if (t.listeners.delete(controller)) {
            try {
              controller.close();
            } catch {
              /* stream already ended */
            }
          }
        };
        if (signal.aborted || !t.open) {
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
          if (!authorized() || (controller.desiredSize ?? 0) <= 0) {
            shutdown();
            return;
          }
          controller.enqueue(encoder.encode(": heartbeat\n\n"));
        }, timeouts.heartbeat);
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

export async function terminalAction(
  projectId: string,
  operation: string,
  data: Record<string, unknown>,
) {
  if (operation === "start") {
    const t = await terminal(projectId);
    return { id: t.id };
  }
  const t = await terminals.get(projectId);
  if (!t || data.id !== t.id || !t.open)
    throw new WorkspaceError(409, "Připoj terminál znovu.");
  if (operation === "input") {
    if (
      typeof data.input !== "string" ||
      !data.input.length ||
      data.input.length > 65536
    )
      throw new WorkspaceError(400, "Neplatný vstup terminálu.");

    await codex.call("command/exec/write", {
      processId: t.id,
      deltaBase64: Buffer.from(data.input).toString("base64"),
    });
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

    await codex.call("command/exec/resize", {
      processId: t.id,
      size: { rows, cols },
    });
  } else if (operation === "close") {
    await codex.call("command/exec/terminate", { processId: t.id });
    terminals.delete(projectId);
  } else throw new WorkspaceError(404, "Operace neexistuje.");
  return { ok: true };
}
