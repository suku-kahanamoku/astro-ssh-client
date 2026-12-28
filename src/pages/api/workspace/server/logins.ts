import { route } from "../../../../modules/CoreModule/server/route";
import { json } from "../../../../modules/CoreModule/server/http";
import { loginPage } from "../../../../modules/ServerModule/server/logins";

export const GET = route(async ({ url }) =>
  json(await loginPage(url.searchParams)),
);
