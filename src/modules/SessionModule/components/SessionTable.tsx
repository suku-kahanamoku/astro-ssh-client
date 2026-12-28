import "../styles/sessions.css";
import { memo, useState } from "react";
import { Trash2 } from "lucide-react";
import { api } from "../../CoreModule/client/api";
import type { SessionRow } from "../../CoreModule/contracts";
import { Confirm } from "../../UIModule/components/Confirm";
import { toast, notifyError } from "../../UIModule/providers/notifications";

const date = new Intl.DateTimeFormat("cs-CZ", {
  dateStyle: "short",
  timeStyle: "short",
});
const labels = { idle: "Neaktivní", busy: "Běží", retry: "Opakuje se" };
type Props = {
  rows: SessionRow[];
  refresh: () => void;
  heading: string;
  id: string;
  filtered?: boolean;
};

const Row = memo(
  function Row({ row, refresh }: { row: SessionRow; refresh: () => void }) {
    const [pending, setPending] = useState(false);
    const title = row.title || "Relace bez názvu";
    const id = encodeURIComponent(row.id);
    const query = "?project=" + encodeURIComponent(row.projectId);
    const url = "/ai/" + id + query;
    async function remove() {
      if (pending) return;
      setPending(true);
      try {
        await api("sessions/" + id + "/delete" + query, {});
        toast.success("Relace byla smazána.");
        refresh();
      } catch (error) {
        notifyError(error);
        setPending(false);
      }
    }
    return (
      <tr
        className="clickable-row"
        onClick={(event) => {
          if (
            event.target instanceof Element &&
            event.currentTarget.contains(event.target) &&
            !event.target.closest("a,button") &&
            !window.getSelection()?.toString()
          )
            location.assign(url);
        }}
      >
        <td>
          <a href={url}>
            <span className="row-name">
              {row.status !== "idle" && (
                <span
                  className="loading loading-spinner loading-sm"
                  aria-hidden
                />
              )}
              {title}
            </span>
          </a>
        </td>
        <td>
          <code>{row.projectName}</code>
        </td>
        <td>
          <span
            className={
              "badge " +
              (row.status === "idle" ? "badge-outline" : "badge-info")
            }
          >
            {labels[row.status]}
          </span>
        </td>
        <td>{row.time?.updated ? date.format(row.time.updated) : "—"}</td>
        <td>
          <Confirm
            title="Smazat relaci?"
            description={
              "„" +
              title +
              "“ · " +
              row.projectName +
              ". " +
              (row.id.startsWith("ses_")
                ? ""
                : "Smažou se i podřízené relace. ") +
              "Smazání je nevratné."
            }
            action="Smazat"
            onConfirm={remove}
          >
            <button
              className="btn btn-sm btn-ghost text-error delete-session"
              disabled={pending}
              aria-label={"Smazat relaci " + title}
              title="Smazat relaci"
            >
              <Trash2 size={17} aria-hidden />
              <span className="delete-label">Smazat</span>
            </button>
          </Confirm>
        </td>
      </tr>
    );
  },
  (prev, next) =>
    prev.refresh === next.refresh &&
    prev.row.id === next.row.id &&
    prev.row.title === next.row.title &&
    prev.row.status === next.row.status &&
    prev.row.projectId === next.row.projectId &&
    prev.row.projectName === next.row.projectName &&
    prev.row.time?.updated === next.row.time?.updated,
);

export function SessionTable({ rows, refresh, heading, id, filtered }: Props) {
  return (
    <section className="workspace-card">
      <div className="panel-heading">
        <h2>{heading}</h2>
        {filtered && <a href="/ai">Všechny projekty</a>}
      </div>
      <div id={id} className="table-shell">
        {rows.length ? (
          <table className="table workspace-table session-table">
            <thead>
              <tr>
                {["Relace", "Projekt", "Stav", "Aktualizováno", "Akce"].map(
                  (label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <Row key={row.id} row={row} refresh={refresh} />
              ))}
            </tbody>
          </table>
        ) : (
          <p>Tady zatím nejsou žádné relace.</p>
        )}
      </div>
    </section>
  );
}
