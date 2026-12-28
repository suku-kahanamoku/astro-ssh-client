import { SessionList } from "../../SessionModule/components/SessionList";
import { useLive } from "../../CoreModule/hooks/useLive";
import { keys } from "../../CoreModule/queries/client";
import { useWorkspace } from "../../CoreModule/hooks/useWorkspace";
import type { WorkspaceStats } from "../../CoreModule/contracts";
import { Notice } from "../../UIModule/components/Notice";
export default function Dashboard() {
  useLive("sessions");
  const { data, error } = useWorkspace<WorkspaceStats>(keys.stats, "stats");
  return (
    <>
      <Notice error={error} />
      <div className="workspace-metrics">
        {[
          ["Běžící relace", data?.running],
          ["Dokončené / neaktivní relace", data?.idle],
          ["Projekty", data?.projects],
        ].map(([label, value]) => (
          <section className="workspace-card metric" key={label}>
            <span>{label}</span>
            <strong>{data ? value : "–"}</strong>
          </section>
        ))}
      </div>
      <SessionList id="running-list" status="running" heading="Běžící relace" />
      <SessionList
        id="finished-list"
        status="idle"
        heading="Dokončené a neaktivní relace"
      />
    </>
  );
}
