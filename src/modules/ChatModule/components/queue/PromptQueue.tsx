import type { QueuedPromptRow } from "../../../CoreModule/contracts";
export function PromptQueue({
  rows,
  pending,
  respond,
}: {
  rows: QueuedPromptRow[];
  pending: boolean;
  respond: (payload: { id: string }) => void;
}) {
  if (!rows?.length) return null;
  return (
    <section className="workspace-action">
      <strong>Fronta · {rows.length}</strong>
      {rows.map((entry) => (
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
  );
}
