import { action } from "../../../../../modules/CoreModule/server/route";
import { workspace } from "../../../../../modules/SessionModule/server/workspace";
export const POST = action(({ id, project }, body) =>
  workspace.rename(id, project, body.title),
);
