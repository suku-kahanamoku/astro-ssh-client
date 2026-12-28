import { recordRequest } from "./metrics";
import type { APIRoute, APIContext } from "astro";
import { checkLocalRequest, apiError, json, readJson } from "./http";
import { WorkspaceError } from "../contracts";
import type { ZodType } from "zod";

export function validated<T>(schema: ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw);
  if (!result.success)
    throw new WorkspaceError(400, "Neplatné parametry požadavku.");
  return result.data;
}

type Context = Pick<APIContext, "request" | "url" | "params" | "cookies"> & {
  id: string;
  project: string | null;
};
export function route(
  handler: (ctx: Context) => Response | Promise<Response>,
): APIRoute {
  return async (ctx) => {
    const start = performance.now();
    let response: Response;
    try {
      checkLocalRequest(ctx.request);
      response = await handler({
        request: ctx.request,
        cookies: ctx.cookies,
        url: ctx.url,
        params: ctx.params,
        id: ctx.params.id ?? "",
        project: ctx.url.searchParams.get("project"),
      });
    } catch (error) {
      response = apiError(error);
    }
    recordRequest(
      ctx.request.method + " " + ctx.routePattern,
      response.status,
      start,
    );
    return response;
  };
}
export function action(
  run: (ctx: Context, body: Record<string, unknown>) => Promise<unknown>,
  status = 200,
) {
  return route(async (ctx) =>
    json((await run(ctx, await readJson(ctx.request))) ?? { ok: true }, status),
  );
}
