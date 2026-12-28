import { WorkspaceError } from "../../CoreModule/contracts";
import { codex, updates, type Fields } from "./codex";

type State = "waiting" | "connected" | "failed";
type Grant = { id: string; code: string; url: string };
type Login = Grant & { state: State; expires: number };

export function createCodexLogin(
  rpc: (method: string, params: Fields) => Promise<any>,
) {
  let current: Login | undefined;
  let replacing = false;
  let starting: Promise<Grant> | undefined;
  const pending = () =>
    current?.state === "waiting" && current.expires > Date.now();
  async function authorize() {
    if (current?.state === "waiting")
      await rpc("account/login/cancel", { loginId: current.id }).catch(
        () => {},
      );
    const previous = await rpc("account/read", { refreshToken: false });
    replacing = Boolean(previous.account);
    const result = await rpc("account/login/start", {
      type: "chatgptDeviceCode",
    });
    if (
      result?.type !== "chatgptDeviceCode" ||
      !/^https:\/\/auth\.openai\.com\/codex\/device\/?$/.test(
        result.verificationUrl,
      ) ||
      typeof result.loginId !== "string" ||
      !result.loginId ||
      !/^[A-Z0-9-]{6,24}$/.test(result.userCode)
    )
      throw new WorkspaceError(502, "Codex neposkytl platný kód zařízení.");
    const grant = {
      id: result.loginId,
      code: result.userCode as string,
      url: result.verificationUrl,
    };
    current = { ...grant, state: "waiting", expires: Date.now() + 900000 };
    return grant;
  }
  return {
    async begin() {
      if (current && pending())
        return { id: current.id, code: current.code, url: current.url };
      if (!starting)
        starting = authorize().finally(() => {
          starting = undefined;
        });
      return starting;
    },
    complete(result: Fields) {
      if (current && current.id === result.loginId) {
        current.state = result.success ? "connected" : "failed";
        current.code = "";
      }
    },
    reset() {
      current = undefined;
    },
    async status(id?: unknown) {
      if (id !== undefined && (!current || current.id !== id))
        throw new WorkspaceError(410, "Přihlášení už není aktivní.");
      const { account } = await rpc("account/read", { refreshToken: false });
      if (pending() && (replacing || account?.type !== "chatgpt"))
        return { state: "waiting" };
      if (pending() && account?.type === "chatgpt" && current) {
        current.state = "connected";
        current.code = "";
      }
      if (account?.type === "chatgpt")
        return { state: "connected", plan: account.planType };
      return { state: current ? "failed" : "signedOut" };
    },
    async cancel() {
      if (current && pending())
        await rpc("account/login/cancel", { loginId: current.id });
      current = undefined;
    },
    async logout() {
      await this.cancel();
      await rpc("account/logout", {});
    },
  };
}
export const openaiLogin = createCodexLogin((method, params) =>
  codex.call(method, params),
);
updates.on("account/login/completed", (result) => openaiLogin.complete(result));
updates.on("disconnect", () => openaiLogin.reset());
export async function needsChatGPT() {
  try {
    return (await openaiLogin.status()).state !== "connected";
  } catch {
    return false;
  }
}
