import { ArrowUp } from "lucide-react";
type Props = {
  start: boolean;
  disabled?: boolean;
  missingProject: boolean;
  sending: boolean;
  hasText: boolean;
  queued?: boolean;
  active?: boolean;
  turn?: string;
  abort: () => void;
  send: (mode: "queue" | "steer") => Promise<void>;
};
export function PromptActions({
  start,
  disabled,
  missingProject,
  sending,
  hasText,
  queued,
  active,
  turn,
  abort,
  send,
}: Props) {
  return (
    <div className="workspace-form-actions">
      <button
        className="btn btn-primary"
        type="submit"
        id={start ? "start-session" : "send-prompt"}
        title={start ? undefined : "Odeslat"}
        disabled={missingProject || disabled || sending || !hasText || queued}
        hidden={queued && hasText}
      >
        {start ? (
          sending ? (
            "Odesílám…"
          ) : (
            "Spustit relaci"
          )
        ) : (
          <>
            <span className="sr-only">{sending ? "Odesílám…" : "Odeslat"}</span>
            {sending ? (
              <span className="loading loading-spinner loading-xs" />
            ) : (
              <ArrowUp size={19} />
            )}
          </>
        )}
      </button>
      {!start && (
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
            disabled={sending || !turn}
            hidden={!active || !hasText}
            onClick={() => void send("steer")}
            title="Předat během běžícího požadavku s jeho modelem a náročností"
          >
            Steer (ihned)
          </button>
          <button
            className="btn btn-outline"
            type="button"
            id="abort-session"
            hidden={!active}
            disabled={sending}
            onClick={abort}
          >
            Zastavit práci
          </button>
        </>
      )}
    </div>
  );
}
