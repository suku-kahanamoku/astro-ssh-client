import type { APIRoute } from "astro";
import { WorkspaceError } from "../../../modules/WorkspaceModule/contracts";
import {
  apiError,
  checkLocalRequest,
  json,
  readJson,
} from "../../../modules/WorkspaceModule/server/http";
import { openaiLogin } from "../../../modules/WorkspaceModule/server/openai";
import { workspace } from "../../../modules/WorkspaceModule/server/workspace";
import {
  streamTerminal,
  terminalAction,
} from "../../../modules/WorkspaceModule/server/terminal";
import { events } from "../../../modules/WorkspaceModule/server/events";
import { withProjectChangeCounts } from "../../../modules/WorkspaceModule/server/connection";

export const ALL: APIRoute = async ({ request, params, url }) => {
  try {
    checkLocalRequest(request);
    const [resource, id, operation, ...rest] = (params.action ?? "").split("/");
    if (rest.length) throw new WorkspaceError(404, "Cesta neexistuje.");
    const project = url.searchParams.get("project");
    if (request.method === "GET") {
      if (resource === "models" && !id) return json(await workspace.models());
      if (resource === "events" && !id) return events(request.signal);
      if (resource === "projects" && !id) {
        const projects = await workspace.inventory();
        return json(
          url.searchParams.get("changes") === "1"
            ? await withProjectChangeCounts(projects)
            : projects,
        );
      }
      if (resource === "projects" && id && !operation)
        return json(await workspace.project(id));
      if (resource === "sessions" && !id)
        return json(await workspace.sessions());
      if (resource === "sessions" && id && operation === "activity")
        return json(
          await workspace.activity(id, project, url.searchParams.get("turn")),
        );
      if (resource === "sessions" && id && !operation) {
        const limit = url.searchParams.get("limit");
        const before = url.searchParams.get("before") ?? undefined;
        if (
          (limit !== null &&
            (!/^\d{1,2}$/.test(limit) ||
              Number(limit) < 1 ||
              Number(limit) > 80)) ||
          (before && (!limit || !/^[A-Za-z0-9_+=/-]{1,512}$/.test(before)))
        )
          throw new WorkspaceError(400, "Neplatné stránkování konverzace.");
        return json(
          await workspace.detail(
            id,
            project,
            limit ? { limit: Number(limit), before } : undefined,
          ),
        );
      }
      if (resource === "terminal" && id && operation === "stream")
        return await streamTerminal(
          id,
          url.searchParams.get("id"),
          request.signal,
        );
    }
    if (request.method === "POST") {
      const body = await readJson(request);
      if (resource === "openai" && !operation) {
        if (id === "start") return json(await openaiLogin.begin());
        if (id === "status") return json(await openaiLogin.status(body.id));
        if (id === "cancel") {
          await openaiLogin.cancel();
          return json({ ok: true });
        }
      }
      if (resource === "sessions" && !id)
        return json(
          await workspace.create(body.projectId, body.prompt, body),
          201,
        );
      if (resource === "terminal" && id && operation)
        return json(await terminalAction(id, operation, body));
      if (resource === "sessions" && id) {
        if (operation === "prompt")
          await workspace.prompt(id, project, body.prompt, body);
        else if (operation === "queue")
          await workspace.enqueue(id, project, body.prompt, body);
        else if (operation === "cancel-queued")
          await workspace.cancelQueued(id, project, body.id);
        else if (operation === "steer")
          await workspace.steer(id, project, body.prompt, body.expectedTurnId);
        else if (operation === "delete") await workspace.remove(id, project);
        else if (operation === "abort") await workspace.abort(id, project);
        else if (
          operation === "permission" &&
          ["once", "always", "reject"].includes(String(body.reply))
        )
          await workspace.reply(id, project, "permission", body.requestId, {
            reply: body.reply,
          });
        else if (operation === "question" && body.reject === true)
          await workspace.reply(
            id,
            project,
            "question",
            body.requestId,
            undefined,
            true,
          );
        else if (
          operation === "question" &&
          Array.isArray(body.answers) &&
          body.answers.length <= 25 &&
          body.answers.every(
            (v) =>
              Array.isArray(v) &&
              v.length <= 30 &&
              v.every((s) => typeof s === "string" && s.length <= 4000),
          )
        )
          await workspace.reply(id, project, "question", body.requestId, {
            answers: body.answers,
          });
        else throw new WorkspaceError(400, "Neplatná akce relace.");
        return json({ ok: true });
      }
    }
    throw new WorkspaceError(404, "Cesta neexistuje.");
  } catch (error) {
    return apiError(error);
  }
};
