import type { APIRoute } from "astro";
import { WorkspaceError } from "../../modules/CoreModule/contracts";
import {
  checkLocalRequest,
  readJson,
  json,
  apiError,
} from "../../modules/CoreModule/server/http";
import { config } from "../../modules/CoreModule/server/config";
import { checkPassword } from "../../modules/AuthModule/server/access";
import {
  recordAttempt,
  type Attempt,
} from "../../modules/AuthModule/server/audit";
import {
  configureClient,
  googleLogin,
} from "../../modules/AuthModule/server/google";
import {
  login,
  logout,
  session,
  consumeChallenge,
} from "../../modules/AuthModule/server/sessions";
import { needsChatGPT } from "../../modules/CodexModule/server/openai";

export const POST: APIRoute = async ({ request, cookies, clientAddress }) => {
  let attempt: Attempt | undefined;
  try {
    checkLocalRequest(request);
    const body = await readJson(request, 32 * 1024);
    if (body.method === "logout") {
      logout(cookies);
      return json({ ok: true });
    }
    if (body.method === "password" || body.method === "google") {
      attempt = {
        method: body.method,
        account:
          body.method === "password" &&
          typeof body.username === "string" &&
          /^[A-Za-z0-9_.-]{1,64}$/.test(body.username)
            ? body.username
            : "",
        success: false,
      };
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
        (email) => {
          if (attempt) attempt.account = email;
        },
      );
      login(cookies, request, "google");
    } else throw new WorkspaceError(400, "Neplatný způsob přihlášení.");
    if (attempt) attempt.success = true;
    return json({
      connect: body.method !== "password" && (await needsChatGPT()),
    });
  } catch (e) {
    return apiError(e);
  } finally {
    if (attempt) recordAttempt(request, clientAddress, attempt);
  }
};
