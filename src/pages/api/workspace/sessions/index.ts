import {
  action,
  route,
  validated,
} from "../../../../modules/CoreModule/server/route";
import { json } from "../../../../modules/CoreModule/server/http";
import { workspace } from "../../../../modules/SessionModule/server/workspace";
import { z } from "zod";
const filters = z.object({
  project: z.string().max(512).optional(),
  status: z.enum(["idle", "running"]).optional(),
  search: z.string().max(200).optional(),
  offset: z.coerce.number().int().min(0).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export const GET = route(async ({ url }) => {
  if (!url.searchParams.size) return json(await workspace.sessions());
  return json(
    await workspace.page(
      validated(filters, Object.fromEntries(url.searchParams)),
    ),
  );
});
export const POST = action(
  (_, body) => workspace.create(body.projectId, body.prompt, body),
  201,
);
