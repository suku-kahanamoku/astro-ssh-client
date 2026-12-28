import { mountComposer } from "./composer";
import { mountPromptOptions } from "./prompt-options";
import { projectActions, projectChangeCount } from "./project-actions";
import { cancelVoiceInput, mountVoiceInput } from "./voice-input";
import { mountOpenAI } from "./openai";
import type { Project, ProjectWithChanges, SessionRow } from "../contracts";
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
  empty: string,
  href?: (row: T) => string,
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
    const url = href?.(value);
    columns(value).forEach((content, i) => {
      const cell = row.insertCell();
      if (i === 0 && url) {
        const a = node("a");
        a.href = url;
        a.append(content);
        cell.append(a);
      } else cell.append(content);
    });
    if (url) {
      row.classList.add("clickable-row");
      row.addEventListener("click", (e) => {
        if (
          e.target instanceof Element &&
          !e.target.closest("a,button") &&
          !window.getSelection()?.toString()
        )
          location.assign(url);
      });
    }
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
    "Tady zatím nejsou žádné relace.",
    sessionLink,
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
  window.addEventListener("pagehide", () => cancelVoiceInput(), { once: true });
  const { view, id, managed } = element("workspace-view").dataset as {
    view: View;
    id?: string;
    managed?: string;
  };
  if (view === "missing") {
    element("connection-status").hidden = true;
    return;
  }
  if (view === "dashboard" || view === "ai") {
    const select = element<HTMLSelectElement>("session-project");
    const projectFilter =
      new URLSearchParams(location.search).get("project") ?? "";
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
        sessionsTable(
          "session-list",
          projectFilter
            ? sessions.filter((s) => s.projectId === projectFilter)
            : sessions,
          refresh,
        );
        if (projectFilter) {
          const project = projects.find((p) => p.id === projectFilter);
          element("session-list-heading").textContent = project
            ? "AI relace · " + project.relative
            : "AI relace projektu";
          element("clear-session-project").hidden = false;
        }
        const snapshot = JSON.stringify(projects.map((p) => p.id));
        if (snapshot !== projectSnapshot) {
          const selected = projectSnapshot ? select.value : projectFilter;
          select.replaceChildren(
            new Option("Vyber projekt", ""),
            ...(managed === "yes"
              ? [new Option("Contabo · celý workspace", "workspace")]
              : []),
            ...projects.map((p) => new Option(p.relative, p.id)),
          );
          element<HTMLButtonElement>("start-session").disabled =
            select.options.length < 2;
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
    if (view === "ai") {
      const promptOptions = mountPromptOptions();
      const prompt = element<HTMLTextAreaElement>("first-prompt");
      mountVoiceInput(prompt);
      const composer = mountComposer(prompt, "new:" + projectFilter);
      element<HTMLFormElement>("new-session-form").addEventListener(
        "submit",
        async (e) => {
          e.preventDefault();
          const form = e.currentTarget as HTMLFormElement;
          const btn = element<HTMLButtonElement>("start-session");
          cancelVoiceInput(form);
          btn.disabled = true;
          btn.textContent = "Spouštím…";
          showError("new-session-error");
          const options = promptOptions.get();
          const draft = prompt.value;
          let redirected = false;
          try {
            const result = await api<{
              id: string;
              projectId: string;
              unconfirmed?: boolean;
            }>("sessions", {
              ...options,
              projectId: select.value,
              prompt: prompt.value,
            });
            if (draft === prompt.value) composer.clear();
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
    }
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
      const actionsByProject = new Map<string, HTMLElement>();
      table(
        element("project-list"),
        ["Projekt", "Cesta k projektu", "Akce"],
        data,
        (p) => {
          const actions = projectActions(p, managed === "yes");
          actionsByProject.set(p.id, actions);
          return [node("span", p.name), node("code", p.directory), actions];
        },
        "Ve workspace nebyly nalezeny žádné Git projekty.",
      );
      if (data.length)
        void api<ProjectWithChanges[]>("projects?changes=1")
          .then((counts) => {
            for (const { id, changedFiles } of counts)
              if (changedFiles)
                actionsByProject
                  .get(id)
                  ?.append(projectChangeCount(changedFiles));
          })
          .catch(() => {
            showError(
              "project-changes-error",
              new Error("Počty nekomitnutých souborů se nepodařilo načíst."),
            );
          });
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
