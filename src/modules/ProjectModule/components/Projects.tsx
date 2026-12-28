import "../styles/projects.css";
import { useEffect, useState } from "react";
import { SquareTerminal, MessagesSquare, ExternalLink } from "lucide-react";
import { api } from "../../CoreModule/client/api";
import { useWorkspace } from "../../CoreModule/hooks/useWorkspace";
import type { Project, ProjectWithChanges } from "../../CoreModule/contracts";
import { ProjectSelect } from "./ProjectSelect";
import { Notice } from "../../UIModule/components/Notice";
import { toast } from "../../UIModule/providers/notifications";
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
const load = (signal: AbortSignal) =>
  api<Project[]>("projects", undefined, signal);
export default function Projects({ managed }: { managed: boolean }) {
  const { data, error } = useWorkspace(load, false);
  const [selected, setSelected] = useState("");
  const [counts, setCounts] = useState(new Map<string, number | undefined>());
  useEffect(() => {
    if (!data?.length) return;
    const controller = new AbortController();
    api<ProjectWithChanges[]>(
      "projects?changes=1",
      undefined,
      controller.signal,
    )
      .then((rows) =>
        setCounts(new Map(rows.map((row) => [row.id, row.changedFiles]))),
      )
      .catch(() => {
        if (!controller.signal.aborted)
          toast.warning("Počty nekomitnutých souborů se nepodařilo načíst.");
      });
    return () => controller.abort();
  }, [data]);
  return (
    <section className="workspace-card">
      <div className="panel-heading">
        <h2>Git projekty</h2>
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
            <tbody>
              {data
                .filter((p) => !selected || selected === p.id)
                .map((p) => (
                  <tr key={p.id}>
                    <td>{p.name}</td>
                    <td>
                      <code>{p.directory}</code>
                    </td>
                    <td>
                      <Actions
                        project={p}
                        managed={managed}
                        count={counts.get(p.id)}
                      />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  );
}
