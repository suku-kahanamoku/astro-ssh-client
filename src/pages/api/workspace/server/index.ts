import { route } from "../../../../modules/CoreModule/server/route";
import { json } from "../../../../modules/CoreModule/server/http";
import { snapshot } from "../../../../modules/ServerModule/server/resources";

export const GET = route(async () => json(await snapshot.read()));
