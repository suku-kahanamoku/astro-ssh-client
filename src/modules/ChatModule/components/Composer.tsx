import "../styles/chat.css";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { api } from "../../CoreModule/client/api";
import type { PromptSettings, Project } from "../../CoreModule/contracts";
import {
  notifyError,
  toast,
  errorText,
} from "../../UIModule/providers/notifications";
import { Notice } from "../../UIModule/components/Notice";
import { mountComposer } from "../client/composer";
import { cancelVoiceInput } from "../client/voice-input";
import { useVoice } from "../hooks/useVoice";
import { useModels } from "../hooks/useModels";
import { PromptOptions } from "./PromptOptions";

export type Editor = { insert: (text: string) => void };
type NewSession = { projects: Project[]; managed: boolean; filter: string };
type Conversation = {
  disabled: boolean;
  active: boolean;
  turn?: string;
  queued: boolean;
  previous: string;
  saved?: PromptSettings;
  send: (mode: string, payload: unknown) => Promise<void>;
};
type Props = { draftKey: string; ref?: Ref<Editor> } & (
  { start: NewSession; chat?: never } | { start?: never; chat: Conversation }
);
export function Composer({ draftKey, ref, chat, start }: Props) {
  const field = useRef<HTMLTextAreaElement>(null);
  const editor = useRef<ReturnType<typeof mountComposer>>(undefined);
  const previous = useRef("");
  previous.current = chat?.previous ?? "";
  const [hasText, setHasText] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string>();
  const [selection, setProject] = useState(start?.filter || "");
  const project =
    start &&
    ((start.managed && selection === "workspace") ||
      start.projects.some((p) => p.id === selection))
      ? selection
      : "";
  const options = useModels(Boolean(chat), chat?.saved);
  const queued = chat?.active || chat?.queued;
  const id = start ? "first-prompt" : "prompt";
  useVoice(field, chat?.disabled);
  useEffect(() => {
    const input = field.current!;
    const control = mountComposer(input, draftKey, () => previous.current);
    editor.current = control;
    setHasText(Boolean(input.value.trim()));
    return control.dispose;
  }, [draftKey]);
  useImperativeHandle(
    ref,
    () => ({
      insert(value) {
        cancelVoiceInput(field.current!);
        editor.current?.insert(value);
      },
    }),
    [],
  );
  async function send(mode: "prompt" | "queue" | "steer") {
    const input = field.current!;
    const prompt = input.value;
    if (
      chat?.disabled ||
      sending ||
      !prompt.trim() ||
      (queued && mode === "prompt") ||
      (mode === "steer" && !chat?.turn)
    )
      return;
    cancelVoiceInput(input);
    setSending(true);
    setError(undefined);
    try {
      const payload = { prompt, ...options.settings };
      if (start) {
        const result = await api<{
          id: string;
          projectId: string;
          unconfirmed?: boolean;
        }>("sessions", { ...payload, projectId: project });
        if (input.value === prompt) editor.current?.clear();
        location.assign(
          "/ai/" +
            encodeURIComponent(result.id) +
            "?project=" +
            encodeURIComponent(result.projectId) +
            "&submitted=" +
            (result.unconfirmed ? "unconfirmed" : "yes"),
        );
        return;
      }
      await chat.send(
        mode,
        mode === "steer" ? { prompt, expectedTurnId: chat.turn } : payload,
      );
      if (mode !== "steer") options.submitted();
      if (input.value === prompt) {
        editor.current?.clear();
        setHasText(false);
      }
      if (mode !== "prompt")
        toast.success(
          mode === "steer"
            ? "Předáno běžícímu požadavku."
            : "Přidáno do fronty.",
        );
    } catch (e) {
      setError(errorText(e));
      notifyError(e);
    }
    setSending(false);
  }
  return (
    <form
      id={start ? "new-session-form" : "prompt-form"}
      className="workspace-form"
      onSubmit={(e) => {
        e.preventDefault();
        void send("prompt");
      }}
    >
      {start && (
        <>
          <label htmlFor="session-project">Projekt</label>
          <select
            required
            className="select"
            id="session-project"
            value={project}
            onChange={(e) => setProject(e.target.value)}
          >
            <option value="">Vyber projekt</option>
            {start.managed && (
              <option value="workspace">Contabo · celý workspace</option>
            )}
            {start.projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.relative}
              </option>
            ))}
          </select>
        </>
      )}
      <div className="chat-composer">
        <label className="sr-only" htmlFor={id}>
          Prompt
        </label>
        <div>
          <textarea
            className="textarea"
            required
            id={id}
            ref={field}
            disabled={chat?.disabled}
            rows={2}
            maxLength={100000}
            onInput={(e) => setHasText(!!e.currentTarget.value.trim())}
            placeholder={
              start
                ? "Co má Codex v projektu udělat?"
                : "Napiš zprávu do této relace…"
            }
          />
        </div>
        <div className="composer-bar">
          <PromptOptions options={options} />
          <div className="workspace-form-actions">
            <button
              className="btn btn-primary"
              type="submit"
              id={start ? "start-session" : "send-prompt"}
              disabled={chat?.disabled || sending || !hasText || queued}
              hidden={queued && hasText}
            >
              {sending ? "Odesílám…" : start ? "Spustit relaci" : "Odeslat"}
            </button>
            {chat && (
              <>
                <button
                  className="btn btn-primary"
                  type="button"
                  id="queue-prompt"
                  disabled={sending}
                  hidden={!queued || !hasText}
                  onClick={() => void send("queue")}
                  title="Odeslat po dokončení běžícího požadavku"
                >
                  Fronta
                </button>
                <button
                  className="btn btn-outline"
                  type="button"
                  id="steer-prompt"
                  disabled={sending || !chat.turn}
                  hidden={!chat.active || !hasText}
                  onClick={() => void send("steer")}
                  title="Předat během běžícího požadavku s jeho modelem a náročností"
                >
                  Steer (ihned)
                </button>
                <button
                  className="btn btn-outline"
                  type="button"
                  id="abort-session"
                  hidden={!chat.active}
                  disabled={sending}
                  onClick={async () => {
                    setSending(true);
                    try {
                      await chat.send("abort", {});
                      toast.info("Požádáno o zastavení.");
                    } catch (e) {
                      notifyError(e);
                    } finally {
                      setSending(false);
                    }
                  }}
                >
                  Zastavit práci
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      <Notice error={error} />
    </form>
  );
}
