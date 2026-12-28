import { action } from "../../../../../modules/CoreModule/server/route";
import { workspace } from "../../../../../modules/SessionModule/server/workspace";
export const POST = action(({ id, project }, b) =>
  workspace.steer(id, project, b.prompt, b.expectedTurnId),
);
