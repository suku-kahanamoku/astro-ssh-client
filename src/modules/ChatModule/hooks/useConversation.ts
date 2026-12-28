import { useCallback, useState, useEffect, useRef } from "react";
import { api } from "../../CoreModule/client/api";
import { useWorkspace } from "../../CoreModule/hooks/useWorkspace";
import type { Detail } from "../../CoreModule/contracts";
import { mergeLatest, type Page } from "../client/history";
import { notifyError, toast } from "../../UIModule/providers/notifications";

export function useConversation(id: string, project: string) {
  const base = "sessions/" + encodeURIComponent(id);
  const query = "?project=" + encodeURIComponent(project);
  const url = base + query + "&limit=40";
  const [history, setHistory] = useState<Page>();
  const [loading, setLoading] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const wasBusy = useRef(false);
  const waitingFor = useRef<string | undefined>(undefined);
  const load = useCallback(
    async (signal: AbortSignal) => {
      const detail = await api<Detail>(url, undefined, signal);
      if (!signal.aborted) setHistory((prev) => mergeLatest(prev, detail));
      return detail;
    },
    [url],
  );
  const { data, error, refresh } = useWorkspace(load);
  const working = data?.status.type === "busy" || data?.status.type === "retry";
  useEffect(() => {
    const link = new URL(location.href);
    const submitted = link.searchParams.get("submitted");
    if (!submitted) return;
    link.searchParams.delete("submitted");
    window.history.replaceState(null, "", link.href);
    if (submitted === "yes") setWaiting(true);
    if (submitted === "unconfirmed")
      toast.warning(
        "Doručení prvního promptu se nepotvrdilo. Před opakováním zkontroluj historii.",
        { duration: Infinity },
      );
  }, []);
  useEffect(() => {
    if (!waiting) return;
    const timeout = setTimeout(() => setWaiting(false), 5000);
    return () => clearTimeout(timeout);
  }, [waiting]);
  useEffect(() => {
    if (!data) return;
    document.getElementById("workspace-title")!.textContent =
      data.session.title || "Relace bez názvu";
    document.getElementById("workspace-description")!.textContent =
      (data.archived ? "Archiv · pouze ke čtení · " : "") +
      data.session.directory;
    const last = data.messages.at(-1);
    if (
      working ||
      (last?.info.role === "assistant" && last.info.id !== waitingFor.current)
    )
      setWaiting(false);
    if (wasBusy.current && !working) toast.info("Požadavek skončil.");
    wasBusy.current = working;
  }, [data, working]);
  async function send(mode: string, payload: unknown) {
    try {
      await api(base + "/" + mode + query, payload);
      if (mode === "prompt") {
        waitingFor.current = data?.messages.at(-1)?.info.id;
        setWaiting(true);
      }
      if (mode === "abort") setWaiting(false);
    } finally {
      refresh();
    }
  }
  async function older() {
    const cursor = history?.nextCursor;
    if (!cursor || loading) return;
    setLoading(true);
    try {
      const page = await api<Page>(
        url + "&before=" + encodeURIComponent(cursor),
      );
      setHistory((old) =>
        old?.nextCursor === cursor
          ? {
              nextCursor: page.nextCursor,
              messages: page.messages.concat(old.messages),
            }
          : old,
      );
    } catch (e) {
      notifyError(e);
    } finally {
      setLoading(false);
    }
  }
  return {
    data,
    history,
    error,
    active: working || waiting,
    working,
    send,
    older,
    loading,
    activityUrl: base + "/activity" + query,
  };
}
