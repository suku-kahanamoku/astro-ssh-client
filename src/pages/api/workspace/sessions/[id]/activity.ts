import { route } from "../../../../../modules/CoreModule/server/route";
import { json } from "../../../../../modules/CoreModule/server/http";
import { workspace } from "../../../../../modules/SessionModule/server/workspace";
export const GET = route(async ({ url, id, project }) =>
  json(await workspace.activity(id, project, url.searchParams.get("turn"))),
);
