import { action } from "../../../../../modules/CoreModule/server/route";
import { terminalAction } from "../../../../../modules/TerminalModule/server/terminal";
export const POST = action(({ id, params }, body) =>
  terminalAction(id, params.operation!, body),
);
