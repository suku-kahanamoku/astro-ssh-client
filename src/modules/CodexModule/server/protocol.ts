import { z } from "zod";
import { WorkspaceError } from "../../CoreModule/contracts";

const items = z.custom<
  Array<
    { type: string; id?: string; clientId?: string } & Record<string, unknown>
  >
>(
  (value) =>
    Array.isArray(value) &&
    value.every((item) => typeof item?.type === "string"),
);
const turn = z.looseObject({
  id: z.string(),
  status: z.string().optional(),
  items,
});
const thread = z.looseObject({
  id: z.string(),
  cwd: z.string(),
  model: z.string().nullish(),
  reasoningEffort: z.string().nullish(),
  status: z.looseObject({ type: z.string() }).nullish(),
  turns: z.array(turn).optional(),
});
export type CodexThread = z.infer<typeof thread>;
const page = z.looseObject({
  data: z.array(z.unknown()),
  nextCursor: z.string().nullish(),
});
const schemas: Record<string, z.ZodType> = {
  "thread/turns/list": page.extend({ data: z.array(turn) }),
  "thread/read": z.looseObject({ thread }),
  "thread/start": z.looseObject({ thread }),
  "thread/resume": z.looseObject({ thread }),
  "turn/start": z.looseObject({
    turn: z.looseObject({ id: z.string(), status: z.string() }),
  }),
  "thread/list": page.extend({
    data: z.array(z.looseObject({ id: z.string(), cwd: z.string() })),
  }),
  "model/list": page.extend({
    data: z.array(
      z.looseObject({
        model: z.string(),
        hidden: z.boolean().optional(),
        supportedReasoningEfforts: z
          .array(z.looseObject({ reasoningEffort: z.string() }))
          .optional(),
      }),
    ),
  }),
};
export function checkResult(method: string, result: unknown) {
  const schema = schemas[method];
  if (schema && !schema.safeParse(result).success)
    throw new WorkspaceError(502, "Neplatná odpověď služby Codex.");
  return result;
}
