import { useCallback, useEffect } from "react";
import { useQuery, type QueryKey } from "@tanstack/react-query";
import { connection } from "../client/connection";
import { api } from "../client/api";
import { queries } from "../queries/client";
import { notifyError, errorText } from "../../UIModule/providers/notifications";

export function useWorkspace<T>(
  key: QueryKey,
  path: string,
  staleTime = 10_000,
) {
  const { data, error, refetch, isFetching } = useQuery<T>(
    {
      queryKey: key,
      queryFn: ({ signal }) => api<T>(path, undefined, signal),
      staleTime,
    },
    queries,
  );
  useEffect(() => {
    if (error) {
      connection(false);
      notifyError(error, "workspace");
    } else if (data !== undefined) connection(true);
  }, [data, error]);
  const refresh = useCallback(() => {
    void refetch();
  }, [refetch]);
  return {
    data,
    error: error ? errorText(error) : undefined,
    refresh,
    isFetching,
  };
}
