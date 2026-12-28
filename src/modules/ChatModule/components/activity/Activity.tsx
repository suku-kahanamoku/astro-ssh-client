export type Part = Record<string, unknown>;
export const record = (v: unknown): Part =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as Part) : {};
export const text = (v: unknown) => (typeof v === "string" ? v : "");
export function Activity({ part }: { part: Part }) {
  const state = record(part.state);
  const status = text(state.status);
  const mark =
    status === "completed"
      ? "✓"
      : status === "inProgress"
        ? "●"
        : status === "failed"
          ? "×"
          : status;
  const changes = Array.isArray(state.changes) ? state.changes.map(record) : [];
  const label = changes.length
    ? changes.map((c) => text(c.path).split("/").pop()).join(", ")
    : text(state.title);
  return (
    <details className="activity-row">
      <summary>
        {[mark, text(part.tool), label].filter(Boolean).join(" · ")}
      </summary>
      {part.tool === "Terminál" ? (
        <>
          <pre>
            {[text(state.cwd), "$ " + text(state.title), text(state.output)]
              .filter(Boolean)
              .join("\n")}
          </pre>
          {typeof state.exitCode === "number" && (
            <small>Návratový kód {state.exitCode}</small>
          )}
        </>
      ) : changes.length ? (
        changes.map((change, i) => (
          <div key={i}>
            <strong>{text(change.path)}</strong>
            <pre>
              {text(change.diff)
                .split("\n")
                .map((line, j) => (
                  <span
                    key={j}
                    className={
                      line.startsWith("+")
                        ? "diff-add"
                        : line.startsWith("-")
                          ? "diff-remove"
                          : undefined
                    }
                  >
                    {line + "\n"}
                  </span>
                ))}
            </pre>
          </div>
        ))
      ) : (
        <pre>{JSON.stringify(state, null, 2)}</pre>
      )}
    </details>
  );
}
