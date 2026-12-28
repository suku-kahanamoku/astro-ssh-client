import {
  action,
  validated,
} from "../../../../../modules/CoreModule/server/route";
import { workspace } from "../../../../../modules/SessionModule/server/workspace";
import { z } from "zod";
export const POST = action(({ id, project }, b) =>
  workspace.reply(id, project, "permission", b.requestId, {
    reply: validated(z.enum(["once", "always", "reject"]), b.reply),
  }),
);
