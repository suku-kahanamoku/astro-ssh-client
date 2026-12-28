import { route } from "../../../modules/CoreModule/server/route";
import { metrics } from "../../../modules/CoreModule/server/metrics";
import { json } from "../../../modules/CoreModule/server/http";
export const GET = route(() => json(metrics()));
