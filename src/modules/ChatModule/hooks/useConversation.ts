import { keys } from "../../CoreModule/queries/client";
import { useLive } from "../../CoreModule/hooks/useLive";
import { detailPath, sessionPath } from "../../../../shared/api/workspace";
import { useState, useEffect, useRef } from "react";
import { api } from "../../CoreModule/client/api";
import { useWorkspace } from "../../CoreModule/hooks/useWorkspace";
import type { Detail } from "../../CoreModule/contracts";
import { mergeLatest, prependPage, type Page } from "../client/history";
import { notifyError, toast } from "../../UIModule/providers/notifications";

export function useConversation(id: string, project: string) {
  const url = detailPath(id, project);
  useLive("detail", id, project);
  const [history, setHistory] = useState<Page>();
  const [loading, setLoading] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const wasBusy = useRef(false);
  const waitingFor = useRef<string | undefined>(undefined);
  const { data, error, refresh } = useWorkspace<Detail>(
    keys.detail(id, project),
    url,
  );
  useEffect(() => {
    if (data) setHistory((old) => mergeLatest(old, data));
  }, [data]);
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
      await api(sessionPath(id, project, mode), payload);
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
      const page = await api<Page>(detailPath(id, project, cursor));
      setHistory((old) => prependPage(old, page, cursor));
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
    activityUrl: sessionPath(id, project, "activity"),
  };
}
