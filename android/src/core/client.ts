import { fetch } from "expo/fetch";
import { encode } from "js-base64";
import type { SessionPage, WorkspaceStats } from "../../../shared/workspace";
import type { Credentials, Detail, Project } from "./contracts";
import { createEventDecoder, type StreamEvent } from "./sse";

import {
  ApiError as WorkspaceError,
  timeouts,
  pageSize,
  sessionPath,
  detailPath,
  workspacePath,
} from "../../../shared/api/workspace";
export { WorkspaceError };
export function createClient({ origin, username, password }: Credentials) {
  const access = "Basic " + encode(`${username}:${password}`);
  const base = origin + workspacePath;
  async function request<T>(
    path: string,
    payload?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const gate = new AbortController();
    const cancel = () => gate.abort();
    if (signal?.aborted) cancel();
    signal?.addEventListener("abort", cancel, { once: true });
    const deadline = setTimeout(cancel, timeouts.request);
    try {
      const response = await fetch(base + path, {
        redirect: "error",
        signal: gate.signal,
        method: payload === undefined ? "GET" : "POST",
        headers: {
          Authorization: access,
          Accept: "application/json",
          ...(payload === undefined
            ? {}
            : { Origin: origin, "Content-Type": "application/json" }),
        },
        body: payload === undefined ? undefined : JSON.stringify(payload),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const error = data as { error?: string } | null;
        throw new WorkspaceError(
          response.status,
          response.status === 401
            ? "Nesprávný uživatel nebo heslo."
            : error?.error || `Workspace API: HTTP ${response.status}.`,
        );
      }
      if (data === null)
        throw new Error("Workspace API vrátilo neplatnou odpověď.");
      return data as T;
    } finally {
      clearTimeout(deadline);
      signal?.removeEventListener("abort", cancel);
    }
  }
  async function stream(
    path: string,
    signal: AbortSignal,
    receive: (event: StreamEvent) => void,
  ) {
    const gate = new AbortController(),
      cancel = () => gate.abort();
    let timedOut = false,
      reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const arm = (ms: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timedOut = true;
        cancel();
      }, ms);
    };
    if (signal.aborted) cancel();
    signal.addEventListener("abort", cancel, { once: true });
    arm(10_000);
    try {
      const response = await fetch(base + path, {
        redirect: "error",
        signal: gate.signal,
        headers: { Authorization: access, Accept: "text/event-stream" },
      });
      if (
        !response.ok ||
        !response.body ||
        !response.headers.get("content-type")?.startsWith("text/event-stream")
      )
        throw new WorkspaceError(
          response.status,
          "Přenos událostí se nepodařilo otevřít.",
        );
      reader = response.body.getReader();
      let ready = !path.startsWith("terminal/");
      const deadline = Date.now() + 8000;
      const read = createEventDecoder((event) => {
        if (event.event === "ready") ready = true;
        receive(event);
      });
      arm(ready ? 35_000 : 8000);
      while (!gate.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) return;
        read(value);
        arm(ready ? 35_000 : Math.max(0, deadline - Date.now()));
      }
    } catch (e) {
      if (timedOut) throw new Error("Přenos událostí se přestal ozývat.");
      throw e;
    } finally {
      cancel();
      clearTimeout(timer!);
      signal.removeEventListener("abort", cancel);
      void reader?.cancel().catch(() => {});
    }
  }
  const e = encodeURIComponent;
  const session = sessionPath;
  const terminal = (project: string, action: string) =>
    `terminal/${e(project)}/${action}`;
  return {
    summarize: async (input: string, signal: AbortSignal) =>
      (await request<{ text: string }>("speech-summary", { input }, signal))
        .text,
    discuss: async (
      payload: import("../../../shared/business/speech").Discussion,
      signal: AbortSignal,
    ) =>
      (
        await request<{
          answer: import("../../../shared/business/speech").VoiceReply;
        }>("discuss", payload, signal)
      ).answer,
    speechEnabled: () => request<{ enabled: boolean }>("speech"),
    speech: (input: string, speed: number, signal: AbortSignal) =>
      request<{ audio: string }>("speech", { input, speed }, signal),
    projects: (signal?: AbortSignal) =>
      request<Project[]>("projects", undefined, signal),
    project: (id: string, signal?: AbortSignal) =>
      request<Project>(`projects/${e(id)}`, undefined, signal),
    sessions: (
      offset: number,
      signal?: AbortSignal,
      status?: string,
      search = "",
    ) =>
      request<SessionPage>(
        "sessions?offset=" +
          offset +
          "&limit=" +
          pageSize.sessions +
          (status ? "&status=" + status : "") +
          (search ? "&search=" + e(search) : ""),
        undefined,
        signal,
      ),
    stats: (signal?: AbortSignal) =>
      request<WorkspaceStats>("stats", undefined, signal),
    detail: (
      id: string,
      project: string,
      signal?: AbortSignal,
      before?: string,
    ) => request<Detail>(detailPath(id, project, before), undefined, signal),
    create: (body: { projectId: string; prompt: string }) =>
      request<{ id: string; projectId: string; unconfirmed?: boolean }>(
        "sessions",
        body,
      ),
    voicePrompt: (
      id: string,
      project: string,
      prompt: string,
      mode: "prompt" | "queue",
    ) => request(session(id, project, mode), { prompt }),
    prompt: (id: string, project: string, prompt: string) =>
      request(session(id, project, "prompt"), { prompt }),
    usage: (id: string, project: string, signal: AbortSignal) =>
      request<import("../../../shared/business/usage").ChatUsage>(
        session(id, project, "usage"),
        undefined,
        signal,
      ),
    renameSession: (id: string, project: string, title: string) =>
      request(session(id, project, "rename"), { title }),
    deleteSession: (id: string, project: string) =>
      request(session(id, project, "delete"), {}),
    abort: (id: string, project: string) =>
      request(session(id, project, "abort"), {}),
    permission: (
      id: string,
      project: string,
      requestId: string,
      reply: "once" | "always" | "reject",
    ) => request(session(id, project, "permission"), { requestId, reply }),
    question: (
      id: string,
      project: string,
      requestId: string,
      answers: string[][] | null,
    ) =>
      request(
        session(id, project, "question"),
        answers ? { requestId, answers } : { requestId, reject: true },
      ),
    events: (
      signal: AbortSignal,
      receive: (event: StreamEvent) => void,
      id?: string,
      project?: string,
    ) =>
      stream(
        id && project
          ? "events?session=" + e(id) + "&project=" + e(project)
          : "events",
        signal,
        receive,
      ),
    openTerminal: (project: string) =>
      request<{ id: string }>(terminal(project, "start"), {}),
    terminalStream: (
      project: string,
      id: string,
      signal: AbortSignal,
      receive: (event: StreamEvent) => void,
    ) => stream(terminal(project, "stream") + `?id=${e(id)}`, signal, receive),
    terminalInput: (project: string, id: string, input: string) =>
      request(terminal(project, "input"), { id, input }),
    terminalResize: (project: string, id: string, rows: number, cols: number) =>
      request(terminal(project, "resize"), { id, rows, cols }),
    terminalClose: (project: string, id: string) =>
      request(terminal(project, "close"), { id }),
  };
}
export type WorkspaceClient = ReturnType<typeof createClient>;
