import { useRef, useState } from "react";
import type { Detail, Question, Permission } from "../../CoreModule/contracts";
import { cancelVoiceInput } from "../client/voice-input";
import { useVoice } from "../hooks/useVoice";
import { notifyError, toast } from "../../UIModule/providers/notifications";

type Send = (mode: string, payload: unknown) => Promise<void>;
function useReply(send: Send, mode: string) {
  const [pending, setPending] = useState(false);
  async function respond(payload: unknown) {
    if (pending) return;
    setPending(true);
    try {
      await send(mode, payload);
      toast.success(
        mode === "permission"
          ? "Rozhodnutí odesláno."
          : mode === "question"
            ? "Odpověď odeslána."
            : "Prompt odebrán z fronty.",
      );
    } catch (e) {
      notifyError(e);
    } finally {
      setPending(false);
    }
  }
  return { pending, respond };
}
function Approval({ item, send }: { item: Permission; send: Send }) {
  const { pending, respond } = useReply(send, "permission");
  return (
    <section className="workspace-action">
      <strong>Schválení požadavku · {item.permission}</strong>
      {item.patterns && (
        <details>
          <summary>Rozsah požadavku</summary>
          <pre>{JSON.stringify(item.patterns, null, 2)}</pre>
        </details>
      )}
      {[
        ["once", "Povolit jednou"],
        ["always", "Povolit vždy v relaci"],
        ["reject", "Zamítnout"],
      ].map(
        ([reply, label]) =>
          (reply !== "always" || item.canRemember !== false) && (
            <button
              className="btn btn-sm btn-outline"
              disabled={pending}
              key={reply}
              onClick={() => void respond({ requestId: item.id, reply })}
            >
              {label}
            </button>
          ),
      )}
    </section>
  );
}
function CustomAnswer({ name }: { name: string }) {
  const ref = useRef<HTMLInputElement>(null);
  useVoice(ref);
  return (
    <>
      <label htmlFor={name}>Vlastní odpověď</label>
      <div>
        <input
          ref={ref}
          id={name}
          name={name}
          className="input input-sm"
          maxLength={4000}
        />
      </div>
    </>
  );
}
function Ask({ item, send }: { item: Question; send: Send }) {
  const { pending, respond } = useReply(send, "question");
  const name = (i: number) => "answer-" + item.id + "-" + i;
  return (
    <form
      className="workspace-action"
      onSubmit={(e) => {
        e.preventDefault();
        cancelVoiceInput(e.currentTarget);
        const form = new FormData(e.currentTarget);
        const answers = item.questions.map((q, i) => {
          const values = form.getAll(name(i));
          const custom = String(form.get(name(i) + "-custom") ?? "").trim();
          return custom
            ? q.multiple
              ? [...values, custom]
              : [custom]
            : values;
        });
        void respond({ requestId: item.id, answers });
      }}
    >
      <strong>Codex čeká na odpověď</strong>
      {item.questions.map((q, i) => (
        <fieldset key={i}>
          <legend>{q.question || q.header}</legend>
          {q.options?.map((opt) => (
            <label key={opt.label}>
              <input
                type={q.multiple ? "checkbox" : "radio"}
                value={opt.label}
                name={name(i)}
              />
              {opt.label}
              {opt.description && " — " + opt.description}
            </label>
          ))}
          {q.custom !== false && <CustomAnswer name={name(i) + "-custom"} />}
        </fieldset>
      ))}
      <button className="btn btn-sm btn-outline" disabled={pending}>
        Odeslat odpovědi
      </button>
      <button
        className="btn btn-sm btn-outline"
        type="button"
        disabled={pending}
        onClick={() => void respond({ requestId: item.id, reject: true })}
      >
        Odmítnout
      </button>
    </form>
  );
}
export function Requests({ data, send }: { data: Detail; send: Send }) {
  const { pending, respond } = useReply(send, "cancel-queued");
  return (
    <div className="chat-requests">
      {data.questions.map((item) => (
        <Ask item={item} send={send} key={item.id} />
      ))}
      {data.permissions.map((item) => (
        <Approval item={item} send={send} key={item.id} />
      ))}
      {!!data.queue?.length && (
        <section className="workspace-action">
          <strong>Fronta · {data.queue.length}</strong>
          {data.queue.map((entry) => (
            <div key={entry.id} className="workspace-form-actions">
              <span className="workspace-queued-prompt">{entry.preview}</span>
              {entry.status === "sending" ? (
                "Odesílá se…"
              ) : (
                <>
                  {entry.status === "unconfirmed" && (
                    <span>Doručení se nepotvrdilo. Zkontroluj historii.</span>
                  )}
                  <button
                    className="btn btn-sm btn-outline"
                    disabled={pending}
                    onClick={() => void respond({ id: entry.id })}
                  >
                    Odebrat
                  </button>
                </>
              )}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
