import { useCallback, useEffect, useRef, useState } from "react";
import { connection } from "../client/connection";
import { notifyError, errorText } from "../../UIModule/providers/notifications";

// One request in flight per view. Batch Codex deltas and skip background tabs.
export function useWorkspace<T>(
  load: (signal: AbortSignal) => Promise<T>,
  live = true,
) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string>();
  const trigger = useRef(() => {});
  const refresh = useCallback(() => trigger.current(), []);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let running = false,
      pending = false,
      lastError = "";
    let timer: number | undefined;
    async function fetchView() {
      if (signal.aborted || document.hidden) return;
      if (running) {
        pending = true;
        return;
      }
      running = true;
      try {
        const next = await load(signal);
        if (signal.aborted) return;
        setData(next);
        setError(undefined);
        lastError = "";
        connection(true);
      } catch (e) {
        if (signal.aborted) return;
        connection(false);
        const message = errorText(e);
        setError(message);
        if (lastError !== message) notifyError(e, "workspace");
        lastError = message;
      } finally {
        running = false;
        if (pending) {
          pending = false;
          void fetchView();
        }
      }
    }
    trigger.current = fetchView;
    const source = live ? new EventSource("/api/workspace/events") : undefined;
    source?.addEventListener("change", () => {
      if (document.hidden || timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        void fetchView();
      }, 400);
    });
    const heartbeat = live ? window.setInterval(fetchView, 5000) : undefined;
    document.addEventListener("visibilitychange", fetchView, { signal });
    function cleanup() {
      controller.abort();
      source?.close();
      clearInterval(heartbeat);
      clearTimeout(timer);
    }
    window.addEventListener("pagehide", cleanup, { signal });
    void fetchView();
    return cleanup;
  }, [load, live]);
  return { data, error, refresh };
}
