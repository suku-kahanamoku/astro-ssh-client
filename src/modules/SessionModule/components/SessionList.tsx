import { pageSize } from "../../../../shared/api/workspace";
import { useSessions } from "../hooks/useSessions";
import { refreshSessions } from "../../CoreModule/hooks/useLive";
import { Notice } from "../../UIModule/components/Notice";
import { SessionTable } from "./SessionTable";

type Props = {
  id: string;
  heading: string;
  project?: string;
  status?: "running" | "idle";
};
export function SessionList({ id, heading, project, status }: Props) {
  const { data, error, go, input, setInput, search, isFetching } = useSessions(
    project,
    status,
  );
  const start = data?.offset ?? 0;
  const total = data?.total ?? 0;
  const size = pageSize.sessions;
  return (
    <section className="workspace-card">
      <div className="panel-heading">
        <h2>{heading}</h2>
        {project && <a href="/ai">Všechny projekty</a>}
        {!status && (
          <input
            type="search"
            aria-label="Hledat relace"
            className="input w-full max-w-sm"
            maxLength={200}
            placeholder="Hledat relace (min. 3 znaky)"
            value={input}
            onChange={(e) => setInput(e.target.value)}
          />
        )}
      </div>
      <Notice error={error} />
      <div id={id} className="table-shell" aria-busy={isFetching}>
        {data ? (
          data.rows.length ? (
            <SessionTable rows={data.rows} refresh={refreshSessions} />
          ) : (
            <p>
              {search
                ? "Žádné odpovídající relace."
                : "Tady zatím nejsou žádné relace."}
            </p>
          )
        ) : (
          !error && "Načítám relace…"
        )}
      </div>
      {total > size && (
        <nav className="session-pages" aria-label={"Stránkování – " + heading}>
          <button
            className="btn btn-sm"
            disabled={!start}
            onClick={() => go(Math.max(0, start - size))}
          >
            Předchozí
          </button>
          <span role="status">
            {start + 1}–{Math.min(start + size, total)} z {total}
          </span>
          <button
            className="btn btn-sm"
            disabled={start + size >= total}
            onClick={() => go(start + size)}
          >
            Další
          </button>
        </nav>
      )}
    </section>
  );
}
