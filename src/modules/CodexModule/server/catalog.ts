import { cached } from "../../CoreModule/server/cache";
import {
  WorkspaceError,
  effortLabels,
  type Effort,
  type PromptModel,
  type PromptSettings,
} from "../../CoreModule/contracts";
import type { codex, Fields } from "./codex";
type Rpc = typeof codex.call;
export async function listPages(
  call: Rpc,
  method: string,
  params: Fields = {},
) {
  const rows: Fields[] = [];
  let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    const res = await call(method, {
      limit: 100,
      ...params,
      cursor,
    });
    rows.push(...res.data);
    if (res.nextCursor && seen.has(res.nextCursor))
      throw new WorkspaceError(502, "Neplatné stránkování Codexu.");
    cursor = res.nextCursor;
    if (cursor) seen.add(cursor);
  } while (cursor);
  return rows;
}

export function modelCatalog(call: Rpc) {
  async function loadModels(): Promise<PromptModel[]> {
    const rows = await listPages(call, "model/list");
    return rows
      .filter((row) => !row.hidden)
      .map((row) => {
        const efforts = (Object.keys(effortLabels) as Effort[]).filter(
          (level) =>
            row.supportedReasoningEfforts?.some(
              (option: Fields) => option.reasoningEffort === level,
            ),
        );
        return {
          model: row.model,
          name: row.displayName || row.model,
          efforts,
          defaultEffort: efforts.includes(row.defaultReasoningEffort)
            ? row.defaultReasoningEffort
            : undefined,
          isDefault: row.isDefault,
        };
      });
  }
  const { read: models, clear } = cached(loadModels, 60_000);
  async function selection({
    model,
    effort,
  }: Record<string, unknown>): Promise<PromptSettings> {
    if (model === undefined && effort === undefined) return {};
    const selected = (await models()).find((item) => item.model === model);
    const level = selected?.efforts.find((item) => item === effort);
    if (!selected || (effort !== undefined && !level))
      throw new WorkspaceError(
        400,
        "Vyber dostupný model a podporovanou náročnost.",
      );
    return { model: selected.model, effort: level ?? selected.defaultEffort };
  }
  return { models, selection, clear };
}
