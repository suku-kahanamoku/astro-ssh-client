import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { useQueries } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api } from "../../CoreModule/client/api";
import { keys, queries } from "../../CoreModule/queries/client";
import type { Project, ProjectWithChanges } from "../../CoreModule/contracts";
import { toast } from "../../UIModule/providers/notifications";

const groupSize = 10;
export function ProjectRows({
  rows,
  actions,
}: {
  rows: Project[];
  actions: (project: Project, count?: number) => ReactNode;
}) {
  const ref = useRef<HTMLTableSectionElement>(null);
  const [margin, setMargin] = useState(0);
  useEffect(() => {
    function measure() {
      if (ref.current)
        setMargin(ref.current.getBoundingClientRect().top + window.scrollY);
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => observer.disconnect();
  }, []);
  const virtual = rows.length > 40;
  const list = useWindowVirtualizer({
    enabled: virtual,
    count: rows.length,
    estimateSize: () => (window.innerWidth < 672 ? 205 : 75),
    getItemKey: (index) => rows[index].id,
    overscan: 5,
    scrollMargin: margin,
  });
  const items = list.getVirtualItems();
  const start = virtual ? (items[0]?.index ?? 0) : 0;
  const end = virtual
    ? (items.at(-1)?.index ?? Math.min(14, rows.length - 1)) + 1
    : rows.length;
  const batches = [];
  for (
    let i = Math.floor(start / groupSize) * groupSize;
    i < end;
    i += groupSize
  ) {
    const ids = rows.slice(i, i + groupSize).map((row) => row.id);
    const params = new URLSearchParams({ changes: "1" });
    for (const id of ids) params.append("id", id);
    batches.push({
      queryKey: [...keys.projects, "counts", ...ids],
      staleTime: 30_000,
      queryFn: ({ signal }: { signal: AbortSignal }) =>
        api<ProjectWithChanges[]>("projects?" + params, undefined, signal),
    });
  }
  const counts = useQueries({ queries: batches }, queries);
  const failed = counts.some((q) => q.isError);
  useEffect(() => {
    if (failed)
      toast.warning("Počty nekomitnutých souborů se nepodařilo načíst.");
  }, [failed]);
  const map = new Map(
    counts
      .flatMap((q) => q.data ?? [])
      .map((row) => [row.id, row.changedFiles]),
  );
  const before = (items[0]?.start ?? margin) - margin;
  const after = list.getTotalSize() - (items.at(-1)?.end ?? margin) + margin;
  return (
    <tbody ref={ref}>
      {before > 0 && (
        <tr aria-hidden className="project-gap" style={{ height: before }} />
      )}
      {rows.slice(start, end).map((p, i) => (
        <tr
          key={p.id}
          data-index={i + start}
          ref={virtual ? list.measureElement : undefined}
        >
          <td>{p.name}</td>
          <td>
            <code>{p.directory}</code>
          </td>
          <td>{actions(p, map.get(p.id))}</td>
        </tr>
      ))}
      {after > 0 && (
        <tr aria-hidden className="project-gap" style={{ height: after }} />
      )}
    </tbody>
  );
}
