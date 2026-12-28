import { SessionList } from "./SessionList";
import { useLive } from "../../CoreModule/hooks/useLive";
import { keys } from "../../CoreModule/queries/client";
import { useWorkspace } from "../../CoreModule/hooks/useWorkspace";
import type { Project } from "../../CoreModule/contracts";
import { Composer } from "../../ChatModule/components/composer/Composer";
import { Notice } from "../../UIModule/components/Notice";

export default function Sessions({
  filter,
  managed,
}: {
  filter: string;
  managed: boolean;
}) {
  useLive("sessions");
  const { data, error } = useWorkspace<Project[]>(
    keys.projects,
    "projects",
    30000,
  );
  const project = data?.find((p) => p.id === filter);
  return (
    <>
      <Notice error={error} />
      <section className="workspace-card" id="new-session">
        <div className="panel-heading">
          <h2>Nová AI relace</h2>
        </div>
        <Composer
          start={{ filter, managed, projects: data ?? [] }}
          draftKey={"new:" + filter}
        />
      </section>
      <SessionList
        id="session-list"
        project={filter}
        heading={
          filter
            ? "AI relace · " + (project?.relative ?? "projekt")
            : "Všechny relace"
        }
      />
    </>
  );
}
