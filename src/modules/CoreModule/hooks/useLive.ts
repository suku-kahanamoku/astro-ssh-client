import { useEffect, useState } from "react";
import {
  parseEvent,
  workspacePath,
  type WorkspaceEvent,
} from "../../../../shared/api/workspace";
import { appendDelta } from "../../../../shared/business/history";
import type { Detail } from "../contracts";
import { keys, queries } from "../queries/client";

export function refreshSessions() {
  void queries.invalidateQueries({ queryKey: keys.sessions });
  void queries.invalidateQueries({ queryKey: keys.stats });
}

export function useLive(
  view: "sessions" | "projects" | "detail",
  id = "",
  project = "",
) {
  const [restores, setRestores] = useState(0);
  useEffect(() => {
    const scope =
      view === "detail"
        ? "?" + new URLSearchParams({ session: id, project })
        : "";
    const source = new EventSource(workspacePath + "events" + scope);
    const key = keys.detail(id, project);
    let pending: number | undefined,
      frame: number | undefined,
      connected = restores > 0;
    let last = Date.now();
    let deltas: Extract<WorkspaceEvent, { type: "delta" }>[] = [];
    function refresh() {
      if (document.hidden) return;
      last = Date.now();
      if (view === "detail") void queries.invalidateQueries({ queryKey: key });
      else if (view === "sessions") refreshSessions();
      else void queries.invalidateQueries({ queryKey: keys.projects });
    }
    function schedule() {
      if (pending !== undefined) return;
      pending = window.setTimeout(() => {
        pending = undefined;
        refresh();
      }, 300);
    }
    function flush() {
      frame = undefined;
      const batch = deltas;
      deltas = [];
      queries.setQueryData<Detail>(key, (old) => {
        let value = old;
        for (const delta of batch) {
          const next = value && appendDelta(value, delta);
          if (!next) {
            schedule();
            return old;
          }
          value = next;
        }
        return value;
      });
    }
    function receive(message: MessageEvent<string>) {
      if (document.hidden) return;
      const event = parseEvent(message.data);
      if (event.type === "account" || event.type === "sync")
        void queries.invalidateQueries({ queryKey: keys.models });
      if (event.type === "sync" || event.type === "account") return schedule();
      if (view === "projects") {
        if (event.type === "projects") schedule();
        return;
      }
      if (view === "sessions") {
        if (event.type === "session") schedule();
        return;
      }
      if (!("sessionId" in event) || event.sessionId !== id) return;
      if (event.type === "delta") {
        deltas.push(event);
        frame ??= window.setTimeout(flush, 60);
      } else schedule();
    }
    source.addEventListener("change", receive);
    source.onopen = () => {
      if (connected) schedule();
      connected = true;
    };
    source.onerror = () => {
      connected = true;
    };
    // Resync on reconnect or visibility change. Poll quickly only when SSE is down.
    const interval = window.setInterval(() => {
      if (document.hidden) return;
      if (
        source.readyState !== EventSource.OPEN ||
        Date.now() - last >= 60_000
      ) {
        last = Date.now();
        refresh();
      }
    }, 5000);
    document.addEventListener("visibilitychange", schedule);
    const stop = () => {
      source.close();
      clearInterval(interval);
      clearTimeout(frame);
      clearTimeout(pending);
      document.removeEventListener("visibilitychange", schedule);
    };
    window.addEventListener("pagehide", stop, { once: true });
    const resume = (event: PageTransitionEvent) => {
      if (event.persisted) setRestores((count) => count + 1);
    };
    window.addEventListener("pageshow", resume);
    return () => {
      stop();
      window.removeEventListener("pagehide", stop);
      window.removeEventListener("pageshow", resume);
    };
  }, [view, id, project, restores]);
}
