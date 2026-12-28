import {
  route,
  validated,
} from "../../../../../modules/CoreModule/server/route";
import { json } from "../../../../../modules/CoreModule/server/http";
import { workspace } from "../../../../../modules/SessionModule/server/workspace";
import { z } from "zod";
const paging = z.object({
  limit: z
    .string()
    .regex(/^\d{1,2}$/)
    .transform(Number)
    .pipe(z.number().min(1).max(80)),
  before: z
    .string()
    .regex(/^[A-Za-z0-9_+=/-]{1,512}$/)
    .optional(),
});
export const GET = route(async ({ url, id, project }) => {
  const page =
    url.searchParams.has("limit") || url.searchParams.has("before")
      ? validated(paging, Object.fromEntries(url.searchParams))
      : undefined;
  return json(await workspace.detail(id, project, page));
});
