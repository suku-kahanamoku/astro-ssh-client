import { useSessions } from "../hooks/useSessions";
import { SessionTable } from "./SessionTable";
import { Composer } from "../../ChatModule/components/Composer";
import { Notice } from "../../UIModule/components/Notice";

export default function Sessions({
  filter,
  managed,
}: {
  filter: string;
  managed: boolean;
}) {
  const { data, error, refresh } = useSessions();
  const project = data?.projects.find((p) => p.id === filter);
  return (
    <>
      <Notice error={error} />
      <section className="workspace-card" id="new-session">
        <div className="panel-heading">
          <h2>Nová AI relace</h2>
        </div>
        <Composer
          start={{ filter, managed, projects: data?.projects ?? [] }}
          draftKey={"new:" + filter}
        />
      </section>
      {data ? (
        <SessionTable
          id="session-list"
          rows={
            filter
              ? data.sessions.filter((s) => s.projectId === filter)
              : data.sessions
          }
          heading={
            filter
              ? "AI relace · " + (project?.relative ?? "projekt")
              : "Všechny relace"
          }
          filtered={!!filter}
          refresh={refresh}
        />
      ) : (
        !error && <p role="status">Načítám relace…</p>
      )}
    </>
  );
}
