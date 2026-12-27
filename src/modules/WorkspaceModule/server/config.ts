import { homedir } from "node:os";
import { isAbsolute, join, normalize } from "node:path";

function expandHome(value: string) {
  return value.startsWith("~/") ? join(homedir(), value.slice(2)) : value;
}

export function workspaceConfig(env: NodeJS.ProcessEnv) {
  const managed = env.WORKSPACE_ON_SERVER === "1";
  const host = managed ? undefined : env.WORKSPACE_SSH_HOST || undefined;
  if (host && !/^[A-Za-z0-9][A-Za-z0-9_.@-]{0,100}$/.test(host))
    throw new Error("Neplatný WORKSPACE_SSH_HOST.");

  const directory =
    env.WORKSPACE_PATH || (host || managed ? "/home/workspace" : "~/Workspace");
  const path = host ? directory : expandHome(directory);
  if (!isAbsolute(path) || /[\r\n\0]/.test(path))
    throw new Error(
      "WORKSPACE_PATH musí být absolutní cesta k adresáři projektů.",
    );
  const root = normalize(path).replace(/\/+$/, "");
  if (!root)
    throw new Error("WORKSPACE_PATH nemůže být kořen souborového systému.");

  const executable = expandHome(env.OPENCODE_PATH || "opencode");
  if (executable !== "opencode" && !isAbsolute(executable))
    throw new Error("OPENCODE_PATH musí být absolutní cesta nebo opencode.");
  return { root, executable, host, managed };
}

export const config = workspaceConfig(process.env);
