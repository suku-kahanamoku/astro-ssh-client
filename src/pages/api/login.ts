import type { APIRoute } from "astro";
import { WorkspaceError } from "../../modules/WorkspaceModule/contracts";
import {
  checkLocalRequest,
  readJson,
  json,
  apiError,
} from "../../modules/WorkspaceModule/server/http";
import { config } from "../../modules/WorkspaceModule/server/config";
import { checkPassword } from "../../modules/WorkspaceModule/server/access";
import {
  configureClient,
  googleLogin,
} from "../../modules/WorkspaceModule/server/google";
import {
  login,
  logout,
  session,
  consumeChallenge,
} from "../../modules/WorkspaceModule/server/sessions";
import { needsChatGPT } from "../../modules/WorkspaceModule/server/openai";

export const POST: APIRoute = async ({ request, cookies }) => {
  try {
    checkLocalRequest(request);
    const body = await readJson(request);
    if (body.method === "logout") {
      logout(cookies);
      return json({ ok: true });
    }
    if (config.managed && body.method !== "google")
      throw new WorkspaceError(403, "Na serveru se přihlas přes Google.");
    if (body.method === "configure") {
      if (session(cookies, request)?.method !== "password")
        throw new WorkspaceError(403, "Nejdřív se přihlas heslem.");
      configureClient(body.clientId);
      return json({ ok: true });
    }
    if (body.method === "password") {
      if (!checkPassword(body.username, body.password))
        throw new WorkspaceError(401, "Nesprávné jméno nebo heslo.");
      login(cookies, request, "password");
    } else if (body.method === "google") {
      const nonce = consumeChallenge(cookies, request, body.nonce);
      if (!nonce)
        throw new WorkspaceError(
          409,
          "Platnost přihlášení vypršela. Otevři přihlášení znovu.",
        );
      await googleLogin(
        body.credential,
        nonce,
        session(cookies, request)?.method === "password",
      );
      login(cookies, request, "google");
    } else throw new WorkspaceError(400, "Neplatný způsob přihlášení.");
    return json({
      connect: body.method !== "password" && (await needsChatGPT()),
    });
  } catch (e) {
    return apiError(e);
  }
};
