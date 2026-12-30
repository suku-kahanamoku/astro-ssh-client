import { TalkButton } from "../../../VoiceModule/Voice";
import { Plus, X } from "lucide-react";
import { PromptActions } from "./PromptActions";
import "../../styles/chat.css";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import { api } from "../../../CoreModule/client/api";
import type { PromptSettings, Project } from "../../../CoreModule/contracts";
import {
  notifyError,
  toast,
  errorText,
} from "../../../UIModule/providers/notifications";
import { ProjectSelect } from "../../../ProjectModule/components/ProjectSelect";
import { Notice } from "../../../UIModule/components/Notice";
import { mountComposer } from "../../client/composer";
import { cancelVoiceInput } from "../../client/voice-input";
import { useVoice } from "../../hooks/useVoice";
import { useModels } from "../../hooks/useModels";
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
  const file = useRef<HTMLInputElement>(null);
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
  async function insertFile(source: File) {
    const target = editor.current;
    try {
      if (source.size > 400000) throw Error("Soubor je příliš velký.");
      const text = new TextDecoder("utf-8", { fatal: true }).decode(
        await source.arrayBuffer(),
      );
      if (text.includes("\0") || !text.trim()) throw Error();
      if (target !== editor.current || !field.current) return;
      cancelVoiceInput(field.current);
      target?.insert(source.name + "\n" + text);
    } catch {
      toast.error("Vyber neprázdný textový soubor v UTF-8 do 400 kB.");
    }
  }
  async function send(mode: "prompt" | "queue" | "steer") {
    const input = field.current!;
    const prompt = input.value;
    if (
      (start && !project) ||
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
          <ProjectSelect
            id="session-project"
            projects={start.projects}
            managed={start.managed}
            value={project}
            onChange={setProject}
          />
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
            rows={chat ? 1 : 2}
            maxLength={100000}
            onInput={(e) => setHasText(!!e.currentTarget.value.trim())}
            placeholder={
              start
                ? "Co má Codex v projektu udělat?"
                : "Napiš zprávu do této relace…"
            }
          />
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-circle clear-prompt"
          title="Vymazat prompt"
          aria-label="Vymazat prompt"
          aria-controls={id}
          disabled={chat?.disabled}
          onClick={() => {
            const input = field.current!;
            cancelVoiceInput(input);
            editor.current?.clear();
            setHasText(false);
            setError(undefined);
            input.focus();
          }}
        >
          <X size={18} aria-hidden />
        </button>
        {chat && (
          <TalkButton
            handoff={async (prompt) => {
              if (chat.disabled || sending)
                throw Error("Zadání nebylo odesláno. Relace není připravená.");
              const mode = queued ? "queue" : "prompt";
              setSending(true);
              try {
                await chat.send(mode, { prompt, ...options.settings });
                return mode;
              } finally {
                setSending(false);
              }
            }}
          />
        )}
        <div className="composer-bar">
          {chat && (
            <>
              <input
                ref={file}
                type="file"
                hidden
                accept="text/*,.md,.json,.csv,.ts,.tsx,.js,.py,.log"
                onChange={(event) => {
                  const source = event.target.files?.[0];
                  event.target.value = "";
                  if (source) void insertFile(source);
                }}
              />
              <button
                type="button"
                className="btn btn-ghost add-text"
                disabled={chat.disabled || sending}
                title="Vložit obsah textového souboru"
                aria-label="Vložit obsah textového souboru"
                onClick={() => file.current?.click()}
              >
                <Plus size={19} />
              </button>
            </>
          )}
          <PromptOptions options={options} />
          <PromptActions
            start={!!start}
            disabled={chat?.disabled}
            missingProject={!!start && !project}
            sending={sending}
            hasText={hasText}
            queued={queued}
            active={chat?.active}
            turn={chat?.turn}
            send={send}
            abort={async () => {
              setSending(true);
              try {
                await chat?.send("abort", {});
                toast.info("Požádáno o zastavení.");
              } catch (e) {
                notifyError(e);
              } finally {
                setSending(false);
              }
            }}
          />
        </div>
      </div>
      <Notice error={error} />
    </form>
  );
}
