import { useCallback, useRef } from "react";
import { api } from "../../CoreModule/client/api";
import { useWorkspace } from "../../CoreModule/hooks/useWorkspace";
import type { Project, SessionRow } from "../../CoreModule/contracts";

// A burst of token updates should not trigger another project inventory scan.
export function useSessions() {
  const projects = useRef<{ rows: Project[]; refreshed: number }>(undefined);
  const load = useCallback(async (signal: AbortSignal) => {
    const cached = projects.current;
    const fresh = cached && Date.now() - cached.refreshed < 15000;
    const [sessions, rows] = await Promise.all([
      api<SessionRow[]>("sessions", undefined, signal),
      fresh ? cached.rows : api<Project[]>("projects", undefined, signal),
    ]);
    if (!fresh && !signal.aborted)
      projects.current = { rows, refreshed: Date.now() };
    return { sessions, projects: rows };
  }, []);
  return useWorkspace(load);
}
