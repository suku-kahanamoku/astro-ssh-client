import { route } from "../../../../../modules/CoreModule/server/route";
import { streamTerminal } from "../../../../../modules/TerminalModule/server/terminal";
export const GET = route(({ request, id, url }) =>
  streamTerminal(id, url.searchParams.get("id"), request.signal),
);
