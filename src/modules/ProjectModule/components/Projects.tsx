import "../styles/projects.css";
import { useState } from "react";
import { api } from "../../CoreModule/client/api";
import { SquareTerminal, MessagesSquare, ExternalLink } from "lucide-react";
import { useLive } from "../../CoreModule/hooks/useLive";
import { keys, queries } from "../../CoreModule/queries/client";
import { ProjectRows } from "./ProjectRows";
import { useWorkspace } from "../../CoreModule/hooks/useWorkspace";
import type { Project } from "../../CoreModule/contracts";
import { ProjectSelect } from "./ProjectSelect";
import { Notice } from "../../UIModule/components/Notice";

// These paths are published by the Contabo preview gateway.
const previews = new Set([
  "astro-collegas",
  "astro-df-admin",
  "astro-etymolog",
  "astro-ligos",
  "astro-pdfgen",
  "astro-prasentace",
  "astro-scaffold",
  "astro-sorry-jako",
  "astro-ssh-client",
  "astro-tram",
  "astro-zajeci",
]);

function Actions({
  project,
  managed,
  count,
}: {
  project: Project;
  managed: boolean;
  count?: number;
}) {
  const id = encodeURIComponent(project.id);
  const preview =
    managed &&
    ((project.relative === "astro/" + project.name &&
      previews.has(project.name)) ||
      (project.relative === "next/diamondfish" &&
        project.name === "diamondfish"));
  const links = [
    { icon: SquareTerminal, title: "Terminál", href: "/projects/" + id },
    {
      icon: MessagesSquare,
      title: "AI relace projektu",
      href: "/ai?project=" + id,
    },
    {
      icon: ExternalLink,
      title: preview ? "Zobrazit projekt" : "Webový náhled není k dispozici",
      href: preview
        ? "https://sorry-jako.eu/dev/" + encodeURIComponent(project.name) + "/"
        : undefined,
      external: true,
    },
  ];
  return (
    <div className="project-actions">
      {links.map(({ icon: Icon, title, href, external }) => (
        <span className="tooltip tooltip-end" data-tip={title} key={title}>
          <a
            className="btn btn-sm btn-square btn-ghost"
            href={href}
            target={external ? "_blank" : undefined}
            rel={external ? "noopener noreferrer" : undefined}
            aria-label={title}
            aria-disabled={!href || undefined}
            tabIndex={href ? undefined : 0}
            role="link"
          >
            <Icon aria-hidden />
          </a>
        </span>
      ))}
      {count ? (
        <span
          className="tooltip tooltip-end project-change-count"
          data-tip="Nekomitnuté soubory"
        >
          <span className="badge badge-sm badge-warning">
            <span className="sr-only">Nekomitnuté soubory </span>
            {count}
          </span>
        </span>
      ) : null}
    </div>
  );
}
export default function Projects({ managed }: { managed: boolean }) {
  useLive("projects");
  const { data, error, isFetching } = useWorkspace<Project[]>(
    keys.projects,
    "projects",
    30000,
  );
  async function refresh() {
    try {
      await queries.query({
        queryKey: keys.projects,
        staleTime: 0,
        queryFn: ({ signal }) =>
          api<Project[]>("projects?refresh=1", undefined, signal),
      });
      await queries.invalidateQueries({
        queryKey: [...keys.projects, "counts"],
      });
    } catch {
      // useWorkspace reports the query error in the panel and in a toast.
    }
  }
  const [selected, setSelected] = useState("");
  const rows = selected ? data?.filter((p) => p.id === selected) : data;
  return (
    <section className="workspace-card">
      <div className="panel-heading">
        <div className="workspace-form-actions">
          <h2>Git projekty</h2>
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            disabled={isFetching}
            onClick={refresh}
          >
            Obnovit
          </button>
        </div>
        {!!data?.length && (
          <ProjectSelect
            id="project-filter"
            projects={data}
            value={selected}
            onChange={setSelected}
          />
        )}
      </div>
      <Notice error={error} />
      <div
        id="project-list"
        aria-busy={!data && !error}
        className="table-shell"
      >
        {!data ? (
          !error && "Načítám projekty…"
        ) : !data.length ? (
          "Ve workspace nebyly nalezeny žádné Git projekty."
        ) : (
          <table className="table workspace-table">
            <thead>
              <tr>
                <th>Projekt</th>
                <th>Cesta k projektu</th>
                <th>Akce</th>
              </tr>
            </thead>
            <ProjectRows
              rows={rows ?? []}
              actions={(p, count) => (
                <Actions project={p} managed={managed} count={count} />
              )}
            />
          </table>
        )}
      </div>
    </section>
  );
}
