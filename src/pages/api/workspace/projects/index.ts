import { route } from "../../../../modules/CoreModule/server/route";
import { json } from "../../../../modules/CoreModule/server/http";
import { WorkspaceError } from "../../../../modules/CoreModule/contracts";
import { workspace } from "../../../../modules/SessionModule/server/workspace";
import {
  refreshInventory,
  withProjectChangeCounts,
} from "../../../../modules/ProjectModule/server/connection";
export const GET = route(async ({ url, request }) => {
  const refresh = url.searchParams.get("refresh") === "1";
  const changes = url.searchParams.get("changes") === "1";
  if (refresh && !changes) refreshInventory();
  const rows = await workspace.inventory();
  if (!changes) return json(rows);
  const ids = new Set(url.searchParams.getAll("id"));
  if (ids.size > 50) throw new WorkspaceError(400, "Příliš mnoho projektů.");
  return json(
    await withProjectChangeCounts(
      ids.size ? rows.filter((p) => ids.has(p.id)) : rows,
      refresh,
      request.signal,
    ),
  );
});
