import WebSocket from "ws";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { EventEmitter } from "node:events";
import { randomUUID } from "node:crypto";
import { WorkspaceError } from "../../CoreModule/contracts";
import { config } from "../../CoreModule/server/config";

// App-server uses a discriminated JSON-RPC protocol. Keep transport records internal.
export type Fields = Record<string, any>;
type Packet = {
  id?: string | number;
  method?: string;
  params?: Fields;
  result?: any;
  error?: { message: string; code?: number };
};
type Pending = {
  resolve: (value: any) => void;
  reject: (e: Error) => void;
  timer?: NodeJS.Timeout;
};
const down = () =>
  new WorkspaceError(
    502,
    "Codex CLI není dostupný. Zkontroluj službu codex-workspace nebo CODEX_PATH.",
  );
export const updates = new EventEmitter();
updates.setMaxListeners(0);

function transport(receive: (line: string) => void, closed: () => void) {
  if (config.managed) {
    const ws = new WebSocket("ws+unix:///run/codex-workspace/app.sock:/", {
      maxPayload: 64 * 1024 * 1024,
      handshakeTimeout: 8000,
    });
    ws.on("message", (chunk) => receive(chunk.toString()));
    ws.once("close", closed);
    ws.on("error", () => ws.terminate());
    return {
      ready: new Promise<void>((ok, fail) => {
        ws.once("open", ok);
        ws.once("close", () => fail(down()));
      }),
      send: (body: string) => ws.send(body),
      dispose: () => ws.terminate(),
    };
  }
  const quote = (s: string) => "'" + s.replaceAll("'", "'\\''") + "'";
  const args = ["app-server", "--listen", "stdio://"];
  const child = config.host
    ? spawn(
        "ssh",
        [
          "-T",
          "-o",
          "BatchMode=yes",
          "-o",
          "StrictHostKeyChecking=yes",
          "-o",
          "ForwardAgent=no",
          "-o",
          "ConnectTimeout=8",
          config.host,
          "cd " +
            quote(config.root) +
            " && exec " +
            quote(config.executable) +
            " app-server --listen stdio://",
        ],
        { stdio: ["pipe", "pipe", "ignore"] },
      )
    : spawn(config.executable, args, {
        cwd: config.root,
        stdio: ["pipe", "pipe", "ignore"],
      });
  child.once("error", closed);
  child.once("close", closed);
  child.stdin.on("error", closed);
  const stop = () => child.kill();
  process.once("exit", stop);
  child.once("close", () => process.off("exit", stop));
  createInterface({ input: child.stdout }).on("line", receive);
  return {
    ready: Promise.resolve(),
    send: (body: string) => child.stdin.write(body + "\n"),
    dispose: stop,
  };
}

export class CodexClient {
  private seq = 0;
  private waiting = new Map<number, Pending>();
  private wire?: ReturnType<typeof transport>;
  private ready?: Promise<void>;
  readonly approvals = new Map<
    string,
    { request: string | number; method: string; params: Fields }
  >();
  private disconnect = () => {
    if (!this.wire) return;
    this.ready = undefined;
    this.wire = undefined;
    for (const entry of this.waiting.values()) {
      clearTimeout(entry.timer);
      entry.reject(down());
    }
    this.waiting.clear();
    this.approvals.clear();
    updates.emit("disconnect");
    updates.emit("change");
  };
  private receive = (line: string) => {
    let message: Packet;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    const { method, id, params = {} } = message;
    if (!method) {
      if (typeof id !== "number") return;
      const pending = this.waiting.get(id);
      if (!pending) return;
      this.waiting.delete(id);
      clearTimeout(pending.timer);
      if (message.error) {
        const value = message.error.message;
        pending.reject(
          new WorkspaceError(
            502,
            "Codex: " +
              String(value)
                .replace(/(Bearer\s+|sk-)[\w.-]+/gi, "[redacted]")
                .slice(0, 480),
          ),
        );
      } else pending.resolve(message.result);
      return;
    }
    if (id !== undefined) {
      if (
        params.threadId &&
        [
          "item/commandExecution/requestApproval",
          "item/fileChange/requestApproval",
          "item/tool/requestUserInput",
          "item/permissions/requestApproval",
        ].includes(method)
      ) {
        this.approvals.set(randomUUID(), { request: id, method, params });
        updates.emit("change");
      } else
        this.send({
          id,
          error: { code: -32601, message: "Unsupported request" },
        });
      return;
    }
    if (method === "serverRequest/resolved")
      for (const [key, req] of this.approvals)
        if (req.request === params.requestId) this.approvals.delete(key);
    if (method !== "error") updates.emit(method, params);
    if (
      method === "error" ||
      /^(thread\/status|turn\/|item\/(started|completed|agentMessage\/delta)|serverRequest\/|account\/)/.test(
        method,
      )
    )
      updates.emit("change");
  };
  private send(message: Packet) {
    if (!this.wire) throw down();
    this.wire.send(JSON.stringify(message));
  }
  private request(method: string, params: Fields, timeout: number) {
    const id = ++this.seq;
    return new Promise<any>((resolve, reject) => {
      const timer = timeout
        ? setTimeout(() => {
            this.waiting.delete(id);
            reject(
              new WorkspaceError(
                504,
                "Codex neodpověděl včas. Zkontroluj stav relace.",
              ),
            );
          }, timeout)
        : undefined;
      timer?.unref();
      this.waiting.set(id, { resolve, reject, timer });
      try {
        this.send({ id, method, params });
      } catch {
        this.waiting.delete(id);
        clearTimeout(timer);
        reject(down());
      }
    });
  }
  private async initialize() {
    const wire = transport(this.receive, () => {
      if (this.wire === wire) this.disconnect();
    });
    this.wire = wire;
    try {
      await wire.ready;
      await this.request(
        "initialize",
        {
          clientInfo: {
            name: "astro_ssh_client",
            title: "Astro SSH Client",
            version: "1.0.0",
          },
          capabilities: { experimentalApi: true },
        },
        8500,
      );
      this.send({ method: "initialized", params: {} });
    } catch {
      if (this.wire === wire) this.disconnect();
      wire.dispose();
      throw down();
    }
  }
  async call(method: string, params: Fields = {}, timeout = 18000) {
    this.ready ??= this.initialize();
    await this.ready;
    return this.request(method, params, timeout);
  }
  respond(key: string, result: Fields) {
    const approval = this.approvals.get(key);
    if (!approval) throw new WorkspaceError(410, "Požadavek už vypršel.");
    this.send({ id: approval.request, result });
    this.approvals.delete(key);
    updates.emit("change");
  }
  close() {
    this.wire?.dispose();
    this.disconnect();
  }
}

export const codex = new CodexClient();
