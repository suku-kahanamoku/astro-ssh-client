import { QueryClient } from "@tanstack/react-query";
import { ApiError } from "../../../../shared/api/workspace";
export { keys } from "../../../../shared/queries/keys";

// Astro islands share a browser cache. Server rendering never fetches private data.
export const queries = new QueryClient({
  defaultOptions: {
    queries: {
      enabled: typeof window !== "undefined",
      staleTime: 10_000,
      gcTime: 300_000,
      retry: (attempt, error) =>
        attempt < 1 && (!(error instanceof ApiError) || error.status >= 500),
      refetchOnWindowFocus: false,
    },
    mutations: { retry: false },
  },
});
if (typeof window !== "undefined") queries.mount();
