import { defineMiddleware } from "astro:middleware";
import { config } from "./modules/CoreModule/server/config";
import { localOrigin } from "./modules/CoreModule/server/http";
import { checkAccess } from "./modules/AuthModule/server/access";
import { session } from "./modules/AuthModule/server/sessions";
import { startPromptQueue } from "./modules/SessionModule/server/workspace";

export const onRequest = defineMiddleware(
  async ({ request, url, clientAddress, cookies, redirect }, next) => {
    const local =
      localOrigin(request) &&
      ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(clientAddress);
    if (!local)
      return new Response("Workspace běží pouze na místním počítači.", {
        status: 403,
      });

    startPromptQueue();
    const path = url.pathname;
    const api = path.startsWith("/api/");
    const native =
      !config.managed &&
      path.startsWith("/api/workspace/") &&
      !request.headers.has("sec-fetch-site") &&
      checkAccess(request.headers.get("authorization"));
    const allowed =
      path === "/login" ||
      path === "/api/login" ||
      native ||
      session(cookies, request);
    const response = allowed
      ? await next()
      : api || request.method !== "GET"
        ? Response.json(
            { error: "Přihlas se do konzole." },
            { status: 401, headers: { "X-Workspace-Login": "required" } },
          )
        : redirect("/login?next=" + encodeURIComponent(path + url.search), 303);
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set(
      "Permissions-Policy",
      "camera=(), microphone=(self), geolocation=()",
    );
    response.headers.set("X-Frame-Options", "DENY");
    response.headers.set(
      "Referrer-Policy",
      path === "/login" ? "strict-origin-when-cross-origin" : "no-referrer",
    );
    return response;
  },
);
