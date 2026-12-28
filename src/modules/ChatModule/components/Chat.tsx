import "../styles/chat.css";
import {
  lazy,
  Suspense,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { PanelRight } from "lucide-react";
import { Notice } from "../../UIModule/components/Notice";
import { useConversation } from "../hooks/useConversation";
import { messageKey } from "../client/history";
import { record } from "./Activity";
import { Message, messageText } from "./Message";
import { Requests } from "./Requests";
import { Composer, type Editor } from "./Composer";

const ToolDrawer = lazy(() => import("./ToolDrawer"));
export default function Chat({ id, project }: { id: string; project: string }) {
  const {
    data,
    history,
    error,
    active,
    working,
    send,
    older,
    loading,
    activityUrl,
  } = useConversation(id, project);
  const log = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor>(null);
  const insert = useCallback(
    (value: string) => editor.current?.insert(value),
    [],
  );
  const [turn, setTurn] = useState<string>();
  const [following, setFollowing] = useState(true);
  const anchor = useRef<{ id: string; top: number } | null>(null);
  async function loadOlder() {
    const first = log.current?.querySelector<HTMLElement>("[data-message-id]");
    if (first)
      anchor.current = {
        id: first.dataset.messageId!,
        top: first.getBoundingClientRect().top,
      };
    setFollowing(false);
    await older();
  }
  useLayoutEffect(() => {
    if (!anchor.current || loading || !log.current) return;
    const el = log.current.querySelector(
      '[data-message-id="' + CSS.escape(anchor.current.id) + '"]',
    );
    if (el)
      log.current.scrollTop +=
        el.getBoundingClientRect().top - anchor.current.top;
    anchor.current = null;
  }, [loading]);
  const last = history?.messages.at(-1);
  const prompt = history?.messages.findLast((m) => m.info.role === "user");
  const steps = Array.isArray(data?.todos) ? data.todos.map(record) : [];
  const state = !data
    ? "Načítám…"
    : data.status.type === "retry"
      ? "Opakuje se"
      : working
        ? "Běží"
        : active
          ? "Čeká na spuštění"
          : "Neaktivní";
  const live =
    working &&
    last?.info.role === "assistant" &&
    (!data?.activeTurnId || last.info.id === data.activeTurnId)
      ? last.parts
      : [];
  useLayoutEffect(() => {
    if (following && log.current)
      log.current.scrollTop = log.current.scrollHeight;
  }, [last, following, active]);
  return (
    <section className="chat-panel">
      <div className="panel-heading">
        <div className="workspace-form-actions">
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            id="open-tools"
            disabled={!data}
            aria-haspopup="dialog"
            onClick={() => setTurn("")}
          >
            <PanelRight size={17} aria-hidden />
            Nástroje
          </button>
          {!!steps.length && (
            <span id="plan-progress">
              Plán {steps.filter((s) => s.status === "completed").length}/
              {steps.length}
            </span>
          )}
        </div>
        <span
          id="session-status"
          className={"badge " + (active ? "badge-info" : "badge-outline")}
          role="status"
        >
          {active && (
            <span className="loading loading-spinner loading-xs" aria-hidden />
          )}
          {state}
        </span>
      </div>
      <div
        ref={log}
        className="chat-log"
        id="chat-log"
        aria-label="Historie konverzace"
        tabIndex={0}
        onScroll={(e) => {
          const el = e.currentTarget;
          setFollowing(el.scrollHeight - el.scrollTop - el.clientHeight < 75);
        }}
      >
        {history?.nextCursor && (
          <button
            className="btn btn-sm btn-ghost"
            disabled={loading}
            onClick={() => void loadOlder()}
          >
            {loading ? "Načítám…" : "Načíst starší zprávy"}
          </button>
        )}
        {history?.messages.length
          ? history.messages.map((message) => (
              <Message
                key={messageKey(message)}
                message={message}
                insert={insert}
                show={setTurn}
                archived={!!data?.archived}
              />
            ))
          : !error && (
              <p>
                {data ? "Relace zatím neobsahuje zprávy." : "Načítám historii…"}
              </p>
            )}
      </div>
      <div className="workspace-chat-footer">
        {!following && (
          <button
            type="button"
            className="btn btn-sm"
            id="jump-latest"
            onClick={() => setFollowing(true)}
          >
            ↓ Nejnovější
          </button>
        )}
        <Notice error={error} />
        {data && <Requests data={data} send={send} />}
        {!data?.archived && (
          <Composer
            ref={editor}
            draftKey={project + ":" + id}
            chat={{
              disabled: !data,
              active,
              turn: data?.activeTurnId,
              queued: !!data?.queue?.length,
              previous: prompt ? messageText(prompt) : "",
              saved: data?.promptSettings,
              send,
            }}
          />
        )}
      </div>
      {turn !== undefined && (
        <Suspense
          fallback={<span className="loading loading-spinner" role="status" />}
        >
          <ToolDrawer
            turn={turn}
            steps={steps}
            close={() => setTurn(undefined)}
            project={project}
            url={activityUrl}
            live={working ? live : undefined}
          />
        </Suspense>
      )}
    </section>
  );
}
