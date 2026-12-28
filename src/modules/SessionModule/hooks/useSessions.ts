import { useState, useEffect } from "react";
import { useWorkspace } from "../../CoreModule/hooks/useWorkspace";
import { keys } from "../../CoreModule/queries/client";
import { pageSize } from "../../../../shared/api/workspace";
import { minSearchLength } from "../../../../shared/search";
import type { SessionPage } from "../../CoreModule/contracts";

export function useSessions(project?: string, status?: "running" | "idle") {
  const [input, setInput] = useState("");
  const [{ offset, search }, setFilter] = useState({ offset: 0, search: "" });
  const term = input.trim().length >= minSearchLength ? input.trim() : "";
  useEffect(() => {
    if (search === term) return;
    const timer = setTimeout(() => setFilter({ offset: 0, search: term }), 200);
    return () => clearTimeout(timer);
  }, [search, term]);
  const params = new URLSearchParams({
    offset: String(offset),
    limit: String(pageSize.sessions),
  });
  if (project) params.set("project", project);
  if (status) params.set("status", status);
  if (search) params.set("search", search);
  const query = useWorkspace<SessionPage>(
    [...keys.sessions, params.toString()],
    "sessions?" + params,
  );
  return {
    ...query,
    input,
    setInput,
    search,
    go: (offset: number) => setFilter({ offset, search }),
  };
}
