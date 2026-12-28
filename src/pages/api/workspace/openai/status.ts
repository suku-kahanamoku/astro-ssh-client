import { action } from "../../../../modules/CoreModule/server/route";
import { openaiLogin } from "../../../../modules/CodexModule/server/openai";
export const POST = action((_, body) => openaiLogin.status(body.id));
