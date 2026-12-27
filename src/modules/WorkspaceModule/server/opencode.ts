import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { access } from "node:fs/promises";
import { WorkspaceError } from "../contracts";

export interface Connection {
  base: URL;
  auth: string;
  socketPath?: string;
}

export async function serve(
  { root, executable }: { root: string; executable: string },
  disconnected: () => void,
): Promise<Connection> {
  try {
    await access(root, constants.R_OK | constants.X_OK);
  } catch {
    throw new WorkspaceError(502, "Ověř adresář WORKSPACE_PATH v .env.");
  }
  const password = randomBytes(32).toString("hex");
  const child = spawn(
    executable,
    ["serve", "--hostname", "127.0.0.1", "--port", "0"],
    {
      cwd: root,
      stdio: ["ignore", "pipe", "ignore"],
      env: {
        ...process.env,
        OPENCODE_SERVER_USERNAME: "opencode",
        OPENCODE_SERVER_PASSWORD: password,
      },
    },
  );
  const stop = () => {
    child.kill();
  };
  process.once("exit", stop);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new WorkspaceError(504, "OpenCode se do 30 sekund nespustil."));
      stop();
    }, 30_000);
    child.once("close", () => {
      clearTimeout(timeout);
      process.off("exit", stop);
      disconnected();
      reject(
        new WorkspaceError(
          502,
          "OpenCode skončil před připojením. Ověř opencode serve.",
        ),
      );
    });
    child.once("error", () =>
      reject(
        new WorkspaceError(
          502,
          "OpenCode nelze spustit. Ověř OPENCODE_PATH v .env.",
        ),
      ),
    );
    let banner = "";
    function listen(chunk: string) {
      banner = (banner + chunk).slice(-4096);
      const match = /listening on (http:\/\/127\.0\.0\.1:\d+)\b/.exec(banner);
      if (!match) return;
      clearTimeout(timeout);
      child.stdout.off("data", listen);
      child.stdout.resume();
      resolve({
        base: new URL(match[1]),
        auth: "Basic " + Buffer.from("opencode:" + password).toString("base64"),
      });
    }
    child.stdout.setEncoding("utf8").on("data", listen);
  });
}
