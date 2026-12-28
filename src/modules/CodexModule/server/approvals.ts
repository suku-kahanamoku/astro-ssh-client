import { codex, type Fields } from "./codex";
import {
  type Permission,
  type Question,
  WorkspaceError,
} from "../../CoreModule/contracts";
export function requests(id: string) {
  const permissions: Permission[] = [],
    questions: Question[] = [];
  for (const [key, { params, method }] of codex.approvals) {
    if (params.threadId !== id) continue;
    if (method === "item/tool/requestUserInput") {
      questions.push({
        id: key,
        questions: params.questions.map((q: Fields) => ({
          ...q,
          custom: q.isOther || !q.options?.length,
        })),
      });
    } else
      permissions.push({
        id: key,
        permission: params.command ?? params.reason ?? "Přístup k souborům",
        patterns: {
          cwd: params.cwd,
          reason: params.reason,
          scope:
            params.permissions ??
            params.additionalPermissions ??
            params.grantRoot,
          actions: params.commandActions,
        },
        canRemember:
          method !== "item/permissions/requestApproval" &&
          (!params.availableDecisions ||
            params.availableDecisions.includes("acceptForSession")),
      });
  }
  return { permissions, questions };
}

export function respond(
  id: string,
  kind: "permission" | "question",
  key: unknown,
  payload: Fields | undefined,
  reject: boolean,
) {
  const pending = typeof key === "string" && codex.approvals.get(key);
  if (
    !pending ||
    pending.params.threadId !== id ||
    (kind === "question") !== (pending.method === "item/tool/requestUserInput")
  )
    throw new WorkspaceError(404, "Požadavek už není aktivní.");
  const approved = ["once", "always"].includes(payload?.reply);
  if (kind === "question") {
    const answers: Record<string, { answers: string[] }> = {};
    if (!reject)
      for (const [i, q] of pending.params.questions.entries()) {
        if (!payload?.answers?.[i]?.length)
          throw new WorkspaceError(400, "Vyplň všechny odpovědi.");
        answers[q.id] = { answers: payload.answers[i] };
      }
    codex.respond(String(key), { answers });
  } else if (pending.method === "item/permissions/requestApproval") {
    codex.respond(String(key), {
      permissions: approved ? pending.params.permissions : {},
      scope: "turn",
    });
  } else {
    const options = pending.params.availableDecisions;
    const decision = !approved
      ? "decline"
      : payload?.reply === "always"
        ? "acceptForSession"
        : "accept";
    if (options && !options.includes(decision))
      throw new WorkspaceError(400, "Codex tuto volbu nenabízí.");
    codex.respond(String(key), { decision });
  }
}
