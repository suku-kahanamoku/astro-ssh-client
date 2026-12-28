import {
  focusManager,
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
  useInfiniteQuery,
} from "@tanstack/react-query";
import { useEffect, useMemo, type PropsWithChildren } from "react";
import { AppState } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import { useConnection, useClient } from "./connection";

import { keys } from "../../../shared/queries/keys";
import { parseEvent } from "../../../shared/api/workspace";
import { appendDelta } from "../../../shared/business/history";
import type { Detail } from "../../../shared/workspace";
export { keys };

export function useSessionEvents(id?: string, project?: string) {
  const { client } = useConnection(),
    queries = useQueryClient(),
    focused = useIsFocused();
  useEffect(() => {
    if (!focused || !client) return;
    let controller: AbortController | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined,
      refresh: ReturnType<typeof setTimeout> | undefined,
      attempt = 0;
    const key = id && project ? keys.detail(id, project) : keys.sessions;
    function invalidate() {
      if (refresh) return;
      refresh = setTimeout(() => {
        refresh = undefined;
        void queries.invalidateQueries({ queryKey: key });
        if (!id) void queries.invalidateQueries({ queryKey: keys.stats });
      }, 400);
    }
    function stop() {
      controller?.abort();
      controller = undefined;
      clearTimeout(retry);
      clearTimeout(refresh);
      refresh = undefined;
    }
    function start() {
      if (!client || controller || AppState.currentState !== "active") return;
      const c = new AbortController();
      controller = c;
      void client
        .events(
          c.signal,
          (message) => {
            if (message.event !== "change") return;
            attempt = 0;
            const event = parseEvent(message.data);
            if (event.type === "projects") {
              void queries.invalidateQueries({ queryKey: keys.projects });
              return;
            }
            if (!id && "sessionId" in event && event.type !== "session") return;
            if (id && "sessionId" in event && event.sessionId !== id) return;
            if (event.type === "delta") {
              const old = queries.getQueryData<Detail>(key);
              const next = old && appendDelta(old, event);
              if (next) {
                queries.setQueryData(key, next);
                return;
              }
            }
            invalidate();
          },
          id,
          project,
        )
        .catch(() => {})
        .finally(() => {
          if (controller !== c) return;
          controller = undefined;
          if (!c.signal.aborted) {
            invalidate();
            retry = setTimeout(start, Math.min(15000, 900 * 2 ** attempt++));
          }
        });
    }
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        invalidate();
        start();
      } else stop();
    });
    start();
    return () => {
      stop();
      listener.remove();
    };
  }, [client, queries, focused, id, project]);
}
export function WorkspaceQueries({ children }: PropsWithChildren) {
  const { client } = useConnection();
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) =>
      focusManager.setFocused(state === "active"),
    );
    return () => sub.remove();
  }, []);
  const queryClient = useMemo(() => {
    // Each authenticated connection has its own in-memory query cache.
    void client;
    return new QueryClient({
      defaultOptions: {
        queries: {
          staleTime: 4000,
          gcTime: 300000,
          retry: 1,
          refetchOnReconnect: true,
        },
        mutations: { retry: false },
      },
    });
  }, [client]);
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}
export function useProjects() {
  const client = useClient(),
    focused = useIsFocused();
  return useQuery({
    queryKey: keys.projects,
    queryFn: ({ signal }) => client.projects(signal),
    enabled: focused,
    staleTime: 30000,
  });
}
export function useProject(id: string) {
  const client = useClient(),
    focused = useIsFocused();
  return useQuery({
    queryKey: keys.project(id),
    queryFn: ({ signal }) => client.project(id, signal),
    enabled: focused && !!id,
    staleTime: 30000,
  });
}
export function useStats() {
  const client = useClient(),
    focused = useIsFocused();
  return useQuery({
    queryKey: keys.stats,
    queryFn: ({ signal }) => client.stats(signal),
    enabled: focused,
    refetchInterval: focused ? 60000 : false,
  });
}
export function useSessions(status?: "idle" | "running", search = "") {
  const client = useClient(),
    focused = useIsFocused();
  const result = useInfiniteQuery({
    queryKey: [...keys.sessions, status, search],
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      client.sessions(pageParam, signal, status, search),
    getNextPageParam: (page) =>
      page.offset + page.rows.length < page.total
        ? page.offset + page.rows.length
        : undefined,
    enabled: focused,
    refetchInterval: focused ? 60000 : false,
  });
  const data = useMemo(
    () => result.data?.pages.flatMap((page) => page.rows),
    [result.data],
  );
  return { ...result, data };
}
export function useDetail(id: string, project: string) {
  const client = useClient(),
    focused = useIsFocused();
  useSessionEvents(id, project);
  return useQuery({
    queryKey: keys.detail(id, project),
    queryFn: ({ signal }) => client.detail(id, project, signal),
    enabled: focused && !!id && !!project,
    refetchInterval: focused ? 30000 : false,
  });
}
