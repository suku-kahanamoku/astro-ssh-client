import { mountOpenAI } from "./openai";
import type { Project, SessionRow } from "../contracts";
import { api, element, node, showError } from "./api";

type View = "dashboard" | "ai" | "session" | "projects" | "project" | "missing";
const date = new Intl.DateTimeFormat("cs-CZ", {
  dateStyle: "short",
  timeStyle: "short",
});
function connection(ok: boolean) {
  const badge = element("connection-status");
  badge.textContent = ok ? "Codex připojeno" : "Codex nedostupné";
  badge.className = `badge ${ok ? "badge-success" : "badge-error"}`;
}
function statusName(status: SessionRow["status"]) {
  return status === "busy"
    ? "Běží"
    : status === "retry"
      ? "Opakuje se"
      : "Neaktivní";
}
const sessionLink = (s: SessionRow) =>
  `/ai/${encodeURIComponent(s.id)}?project=${encodeURIComponent(s.projectId)}`;
function table<T>(
  target: HTMLElement,
  headers: string[],
  rows: T[],
  columns: (row: T) => HTMLElement[],
  href: (row: T) => string,
  empty: string,
) {
  const snapshot = JSON.stringify(rows);
  if (target.dataset.snapshot === snapshot) return;
  target.dataset.snapshot = snapshot;
  target.setAttribute("aria-busy", "false");
  const focused =
    target.contains(document.activeElement) &&
    document.activeElement instanceof HTMLAnchorElement
      ? document.activeElement.href
      : undefined;
  if (!rows.length) {
    target.replaceChildren(node("p", empty));
    return;
  }
  const shell = node("div", undefined, "table-shell");
  const table = node("table", undefined, "table workspace-table");
  const head = table.createTHead().insertRow();
  headers.forEach((text) => {
    const th = node("th", text);
    th.scope = "col";
    head.append(th);
  });
  const body = table.createTBody();
  rows.forEach((value) => {
    const row = body.insertRow();
    columns(value).forEach((content, i) => {
      const cell = row.insertCell();
      if (i === 0) {
        const a = node("a");
        a.href = href(value);
        a.append(content);
        cell.append(a);
      } else cell.append(content);
    });
    row.addEventListener("click", (e) => {
      if (
        e.target instanceof Element &&
        !e.target.closest("a,button") &&
        !window.getSelection()?.toString()
      )
        location.assign(href(value));
    });
  });
  shell.append(table);
  target.replaceChildren(shell);
  if (focused)
    [...target.querySelectorAll("a")]
      .find((a) => a.href === focused)
      ?.focus({ preventScroll: true });
}
function sessionsTable(
  id: string,
  values: SessionRow[],
  refresh: () => Promise<void>,
) {
  table(
    element(id),
    ["Relace", "Projekt", "Stav", "Aktualizováno", "Akce"],
    values,
    (s) => {
      const name = node("span", undefined, "row-name");
      if (s.status !== "idle") {
        const spinner = node(
          "span",
          undefined,
          "loading loading-spinner loading-sm",
        );
        spinner.setAttribute("aria-hidden", "true");
        name.append(spinner);
      }
      const title = s.title || "Relace bez názvu";
      name.append(document.createTextNode(title));
      const remove = node(
        "button",
        "Smazat",
        "btn btn-sm btn-ghost text-error delete-session",
      );
      remove.type = "button";
      remove.setAttribute("aria-label", "Smazat relaci " + title);
      remove.addEventListener("click", async () => {
        const warning = s.id.startsWith("ses_")
          ? "Smazání je nevratné."
          : "Smažou se i podřízené relace. Smazání je nevratné.";
        if (
          !window.confirm(
            `Smazat relaci „${title}“ v projektu ${s.projectName}?\n${warning}`,
          )
        )
          return;
        remove.disabled = true;
        try {
          await api(
            `sessions/${encodeURIComponent(s.id)}/delete?project=${encodeURIComponent(s.projectId)}`,
            {},
          );
          await refresh();
        } catch (error) {
          window.alert(
            error instanceof Error
              ? error.message
              : "Relaci se nepodařilo smazat.",
          );
        } finally {
          remove.disabled = false;
        }
      });
      return [
        name,
        node("code", s.projectName),
        node(
          "span",
          statusName(s.status),
          `badge ${s.status === "idle" ? "badge-outline" : "badge-info"}`,
        ),
        node("span", s.time?.updated ? date.format(s.time.updated) : "—"),
        remove,
      ];
    },
    sessionLink,
    "Tady zatím nejsou žádné relace.",
  );
}

function observe(update: () => Promise<void>) {
  let running = false,
    pending = false,
    stopped = false,
    queued: number | undefined;
  const refresh = async () => {
    if (stopped) return;
    if (running) {
      pending = true;
      return;
    }
    running = true;
    try {
      await update();
      connection(true);
      showError("workspace-error");
    } catch (e) {
      connection(false);
      showError("workspace-error", e);
    } finally {
      running = false;
      if (pending) {
        pending = false;
        void refresh();
      }
    }
  };
  const bus = new EventSource("/api/workspace/events");
  bus.addEventListener("change", () => {
    if (queued !== undefined) return;
    queued = window.setTimeout(() => {
      queued = undefined;
      void refresh();
    }, 400);
  });
  const heartbeat = window.setInterval(() => {
    if (!document.hidden) void refresh();
  }, 5000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void refresh();
  });
  window.addEventListener(
    "pagehide",
    () => {
      stopped = true;
      bus.close();
      clearInterval(heartbeat);
      clearTimeout(queued);
    },
    { once: true },
  );
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) location.reload();
  });
  void refresh();
  return refresh;
}

export async function startView() {
  mountOpenAI();
  const { view, id } = element("workspace-view").dataset as {
    view: View;
    id?: string;
  };
  if (view === "missing") {
    element("connection-status").hidden = true;
    return;
  }
  if (view === "dashboard" || view === "ai") {
    const select = element<HTMLSelectElement>("session-project");
    let projectSnapshot = "";
    const refresh = observe(async () => {
      const [sessions, projects] = await Promise.all([
        api<SessionRow[]>("sessions"),
        api<Project[]>("projects"),
      ]);
      if (view === "dashboard") {
        const active = sessions.filter((s) => s.status !== "idle");
        const done = sessions.filter((s) => s.status === "idle");
        element("running-count").textContent = String(active.length);
        element("finished-count").textContent = String(done.length);
        element("project-count").textContent = String(projects.length);
        sessionsTable("running-list", active, refresh);
        sessionsTable("finished-list", done, refresh);
      } else {
        sessionsTable("session-list", sessions, refresh);
        const snapshot = JSON.stringify(projects.map((p) => p.id));
        if (snapshot !== projectSnapshot) {
          const selected = select.value;
          select.replaceChildren(
            new Option("Vyber projekt", ""),
            ...(element("workspace-view").dataset.managed === "yes"
              ? [new Option("Contabo · celý workspace", "workspace")]
              : []),
            ...projects.map((p) => new Option(p.relative, p.id)),
          );
          element<HTMLButtonElement>("new-session-form").querySelector(
            "button",
          )!.disabled = select.options.length < 2;
          if (
            Array.from(select.options).some(
              (option) => option.value === selected,
            )
          )
            select.value = selected;
          projectSnapshot = snapshot;
        }
      }
    });
    if (view === "ai")
      element<HTMLFormElement>("new-session-form").addEventListener(
        "submit",
        async (e) => {
          e.preventDefault();
          const form = e.currentTarget as HTMLFormElement;
          const btn = form.querySelector("button")!;
          btn.disabled = true;
          btn.textContent = "Spouštím…";
          showError("new-session-error");
          let redirected = false;
          try {
            const result = await api<{
              id: string;
              projectId: string;
              unconfirmed?: boolean;
            }>("sessions", {
              projectId: select.value,
              prompt: element<HTMLTextAreaElement>("first-prompt").value,
            });
            redirected = true;
            location.assign(
              `/ai/${encodeURIComponent(result.id)}?project=${encodeURIComponent(result.projectId)}&submitted=${result.unconfirmed ? "unconfirmed" : "yes"}`,
            );
          } catch (err) {
            showError("new-session-error", err);
            void refresh();
          } finally {
            if (!redirected) {
              btn.disabled = false;
              btn.textContent = "Spustit relaci";
            }
          }
        },
      );
    return;
  }
  if (view === "session" && id) {
    const { mountChat } = await import("./chat");
    mountChat(
      id,
      new URLSearchParams(location.search).get("project") ?? "",
      observe,
    );
    return;
  }
  try {
    if (view === "projects") {
      const data = await api<Project[]>("projects");
      table(
        element("project-list"),
        ["Projekt", "Cesta k projektu"],
        data,
        (p) => [node("span", p.name), node("code", p.directory)],
        (p) => "/projects/" + encodeURIComponent(p.id),
        "Ve workspace nebyly nalezeny žádné Git projekty.",
      );
    } else if (id) {
      const p = await api<Project>("projects/" + encodeURIComponent(id));
      element("workspace-title").textContent = p.name;
      element("workspace-description").textContent = p.directory;
      const { mountTerminal } = await import("./terminal");
      mountTerminal(p.id);
    }
    connection(true);
  } catch (e) {
    connection(false);
    showError("workspace-error", e);
  }
}
