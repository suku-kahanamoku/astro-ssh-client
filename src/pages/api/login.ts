import type { APIRoute } from "astro";
import { WorkspaceError } from "../../modules/WorkspaceModule/contracts";
import {
  checkLocalRequest,
  readJson,
  json,
  apiError,
} from "../../modules/WorkspaceModule/server/http";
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
    } else if (body.method === "google" || body.method === "link") {
      const link = body.method === "link";
      if (
        link &&
        (typeof body.clientId !== "string" ||
          (session(cookies, request)?.method !== "password" &&
            !checkPassword(body.username, body.password)))
      )
        throw new WorkspaceError(
          403,
          "Pro propojení ověř jméno a heslo konzole.",
        );
      await googleLogin(
        body.credential,
        consumeChallenge(cookies, request),
        link ? body.clientId : undefined,
      );
      login(cookies, request, "google");
    } else throw new WorkspaceError(400, "Neplatný způsob přihlášení.");
    return json({ connect: body.method !== "password" && needsChatGPT() });
  } catch (e) {
    return apiError(e);
  }
};
