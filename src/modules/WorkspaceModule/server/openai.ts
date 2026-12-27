import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { WorkspaceError } from "../contracts";
import { config } from "./config";
import { fetchOpenCode } from "./connection";

type Login = {
  id: string;
  state: "waiting" | "connected" | "failed";
  expires: number;
};

type Transport = (
  path: string,
  method: number | undefined,
  signal: AbortSignal,
) => Promise<Response>;

const unavailable = () =>
  new WorkspaceError(502, "OpenCode nemohl zahájit přihlášení k ChatGPT.");
const deviceUrl = "https://auth.openai.com/codex/device";

export function createOpenAILogin(request: Transport) {
  // OpenCode holds one pending device grant per provider, shared across tabs.
  let current: Login | undefined;

  async function complete(login: Login, method: number) {
    try {
      const result = await request(
        "/provider/openai/oauth/callback",
        method,
        AbortSignal.timeout(15 * 60_000),
      );
      login.state =
        result.ok && (await result.json()) === true ? "connected" : "failed";
    } catch {
      login.state = "failed";
    }
  }

  return {
    async begin() {
      if (current?.state === "waiting" && current.expires > Date.now())
        throw new WorkspaceError(
          409,
          "Přihlášení už probíhá. Dokonči ho v původní kartě, nebo počkej na vypršení kódu.",
        );
      const login: Login = {
        id: randomUUID(),
        state: "waiting",
        expires: Date.now() + 15 * 60_000,
      };
      current = login;
      try {
        const res = await request(
          "/provider/auth",
          undefined,
          AbortSignal.timeout(12_000),
        );
        if (!res.ok) throw unavailable();
        const methods = (await res.json()).openai;
        const method = Array.isArray(methods)
          ? methods.findIndex(
              (m) => m?.type === "oauth" && /headless/i.test(m.label),
            )
          : -1;
        if (method === -1)
          throw new WorkspaceError(
            502,
            "Tato verze OpenCode nenabízí přihlášení přes kód zařízení.",
          );
        const auth = await request(
          "/provider/openai/oauth/authorize",
          method,
          AbortSignal.timeout(15_000),
        );
        if (!auth.ok) throw unavailable();
        const challenge = await auth.json();
        const code = /\b[A-Z0-9]{4,6}-[A-Z0-9]{4,6}\b/.exec(
          challenge?.instructions,
        )?.[0];
        if (
          !code ||
          challenge?.method !== "auto" ||
          challenge.url !== deviceUrl
        )
          throw unavailable();
        // OpenCode polls the provider and persists its tokens. The browser only sees the device code.
        void complete(login, method);
        return { id: login.id, url: deviceUrl, code };
      } catch (e) {
        current = undefined;
        throw e instanceof WorkspaceError ? e : unavailable();
      }
    },
    status(id: unknown) {
      if (!current || current.id !== id || current.expires <= Date.now())
        throw new WorkspaceError(
          410,
          "Přihlašovací kód vypršel. Spusť přihlášení znovu.",
        );
      return { state: current.state };
    },
  };
}

export const openaiLogin = createOpenAILogin((path, method, signal) =>
  fetchOpenCode(
    path,
    config.root,
    method === undefined ? "GET" : "POST",
    method === undefined ? undefined : { method },
    signal,
  ),
);

// The managed OpenCode service uses the same service account and XDG data directory.
export function needsChatGPT() {
  if (!config.managed) return false;
  try {
    const data =
      process.env.XDG_DATA_HOME || join(homedir(), ".local", "share");
    const { openai } = JSON.parse(
      readFileSync(join(data, "opencode", "auth.json"), "utf8"),
    );
    return (
      !openai || (openai.type === "oauth" && !(openai.expires > Date.now()))
    );
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT";
  }
}
