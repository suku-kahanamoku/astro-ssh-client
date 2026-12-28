import {
  action,
  validated,
} from "../../../../../modules/CoreModule/server/route";
import { workspace } from "../../../../../modules/SessionModule/server/workspace";
import { z } from "zod";
export const POST = action(({ id, project }, b) =>
  workspace.reply(
    id,
    project,
    "question",
    b.requestId,
    b.reject === true
      ? undefined
      : {
          answers: validated(
            z.array(z.array(z.string().max(4000)).max(30)).max(25),
            b.answers,
          ),
        },
    b.reject === true,
  ),
);
