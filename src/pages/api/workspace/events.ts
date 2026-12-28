import { streamAccess } from "../../../modules/AuthModule/server/sessions";
import { route } from "../../../modules/CoreModule/server/route";
import { workspace } from "../../../modules/SessionModule/server/workspace";
import { events } from "../../../modules/CodexModule/server/events";
export const GET = route(async ({ cookies, url, request, project }) => {
  const session = url.searchParams.get("session");
  if (session) await workspace.verify(session, project);
  return events(
    request.signal,
    session || undefined,
    streamAccess(cookies, request),
  );
});
