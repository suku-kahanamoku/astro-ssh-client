import "../styles/sessions.css";
import { memo } from "react";
import type { SessionRow } from "../../CoreModule/contracts";
import { SessionControls } from "../../ChatModule/components/session/SessionControls";

const date = new Intl.DateTimeFormat("cs-CZ", {
  dateStyle: "short",
  timeStyle: "short",
});
const labels = { idle: "Neaktivní", busy: "Běží", retry: "Opakuje se" };
type Props = {
  rows: SessionRow[];
  refresh: () => void;
};

const Row = memo(
  function Row({ row, refresh }: { row: SessionRow; refresh: () => void }) {
    const title = row.title || "Relace bez názvu";
    const id = encodeURIComponent(row.id);
    const query = "?project=" + encodeURIComponent(row.projectId);
    const url = "/ai/" + id + query;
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
          <div className="flex justify-end">
            <SessionControls
              id={row.id}
              project={row.projectId}
              title={row.title}
              description={row.projectName}
              refresh={refresh}
            />
          </div>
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

export function SessionTable({ rows, refresh }: Props) {
  return (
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
  );
}
