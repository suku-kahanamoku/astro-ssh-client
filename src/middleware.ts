import { defineMiddleware } from "astro:middleware";
import { checkAccess } from "./modules/WorkspaceModule/server/access";

export const onRequest = defineMiddleware(
  async ({ request, url, clientAddress }, next) => {
    const local =
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
      ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(clientAddress);
    if (!local)
      return new Response("Workspace běží pouze na místním počítači.", {
        status: 403,
      });
    if (!checkAccess(request.headers.get("authorization"))) {
      return new Response(
        "Přihlášení: údaje najdeš v ~/.local/state/astro-ssh-client/workspace-access.txt.",
        {
          status: 401,
          headers: {
            "WWW-Authenticate": 'Basic realm="Contabo Workspace"',
            "Content-Type": "text/plain; charset=utf-8",
            "Cache-Control": "no-store",
          },
        },
      );
    }
    const response = await next();
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Frame-Options", "DENY");
    response.headers.set("Referrer-Policy", "no-referrer");
    return response;
  },
);
