import { useSessions } from "../../SessionModule/hooks/useSessions";
import { SessionTable } from "../../SessionModule/components/SessionTable";
import { Notice } from "../../UIModule/components/Notice";
export default function Dashboard() {
  const { data, error, refresh } = useSessions();
  const running = data?.sessions.filter((s) => s.status !== "idle") ?? [];
  const idle = data?.sessions.filter((s) => s.status === "idle") ?? [];
  return (
    <>
      <Notice error={error} />
      <div className="workspace-metrics">
        {[
          ["Běžící relace", running.length],
          ["Dokončené / neaktivní relace", idle.length],
          ["Projekty", data?.projects.length],
        ].map(([label, value]) => (
          <section className="workspace-card metric" key={label}>
            <span>{label}</span>
            <strong>{data ? value : "–"}</strong>
          </section>
        ))}
      </div>
      {data ? (
        <>
          <SessionTable
            id="running-list"
            rows={running}
            refresh={refresh}
            heading="Běžící relace"
          />
          <SessionTable
            id="finished-list"
            rows={idle}
            refresh={refresh}
            heading="Dokončené a neaktivní relace"
          />
        </>
      ) : (
        !error && <p role="status">Načítám relace…</p>
      )}
    </>
  );
}
