import "../styles/chat.css";
import { lazy, Suspense, useCallback, useRef, useState } from "react";
import { PanelRight } from "lucide-react";
import { Notice } from "../../UIModule/components/Notice";
import { useConversation } from "../hooks/useConversation";
import { MessageList } from "./conversation/MessageList";
import { record } from "./activity/Activity";
import { messageText } from "./conversation/Message";
import { Requests } from "./approvals/Requests";
import { Composer, type Editor } from "./composer/Composer";

const ToolDrawer = lazy(() => import("./activity/ToolDrawer"));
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

  const editor = useRef<Editor>(null);
  const insert = useCallback(
    (value: string) => editor.current?.insert(value),
    [],
  );
  const [turn, setTurn] = useState<string>();
  const [following, setFollowing] = useState(true);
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
      <MessageList
        page={history}
        pending={!data}
        error={error}
        archived={!!data?.archived}
        following={following}
        follow={setFollowing}
        loading={loading}
        older={older}
        insert={insert}
        show={setTurn}
      />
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
