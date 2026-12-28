import { api, element, node } from "./api";

type Part = Record<string, unknown>;
export const record = (input: unknown): Part =>
  input && typeof input === "object" && !Array.isArray(input)
    ? (input as Part)
    : {};
export const text = (input: unknown) =>
  typeof input === "string" ? input : "";

export function activityRow(part: Part) {
  const state = record(part.state);
  const title = text(part.tool);
  const status = text(state.status);
  const mark =
    status === "completed"
      ? "✓"
      : status === "inProgress"
        ? "●"
        : status === "failed"
          ? "×"
          : status;
  const row = node("details", undefined, "activity-row");
  const changes = Array.isArray(state.changes) ? state.changes.map(record) : [];
  const label = changes.length
    ? changes.map((change) => text(change.path).split("/").pop()).join(", ")
    : text(state.title);
  row.append(node("summary", [mark, title, label].filter(Boolean).join(" · ")));
  if (title === "Terminál") {
    row.append(
      node(
        "pre",
        [text(state.cwd), "$ " + text(state.title), text(state.output)]
          .filter(Boolean)
          .join("\n"),
      ),
    );
    if (typeof state.exitCode === "number")
      row.append(node("small", "Návratový kód " + state.exitCode));
  } else if (changes.length) {
    for (const change of changes) {
      row.append(node("strong", text(change.path)));
      const diff = node("pre");
      for (const line of text(change.diff).split("\n")) {
        diff.append(
          node(
            "span",
            line + "\n",
            line.startsWith("+")
              ? "diff-add"
              : line.startsWith("-")
                ? "diff-remove"
                : "",
          ),
        );
      }
      row.append(diff);
    }
  } else row.append(node("pre", JSON.stringify(state, null, 2)));
  return row;
}

export function mountTools(project: string, url: string) {
  const dialog = element<HTMLDialogElement>("developer-tools");
  const terminal = element<HTMLAnchorElement>("project-terminal");
  terminal.href = "/projects/" + encodeURIComponent(project);
  terminal.hidden = !project;
  const activity = element("tools-activity");
  const plan = element("tools-plan");
  const progress = element("plan-progress");
  let generation = 0;
  let latest = true;
  let working = false;
  let live: Part[] = [];
  let snapshot = "";
  function render(parts: Part[]) {
    const open = Array.from(
      activity.querySelectorAll("details"),
      (item) => item.open,
    );
    const rows = parts.map(activityRow);
    rows.forEach((row, index) => (row.open = open[index] ?? false));
    activity.replaceChildren(
      ...(rows.length
        ? rows
        : [
            node(
              "p",
              "Pro tento požadavek nejsou zaznamenané příkazy ani změny souborů.",
            ),
          ]),
    );
  }
  async function show(turn?: string) {
    const current = ++generation;
    latest = !turn;
    plan.hidden = !latest;
    element("tools-title").textContent = turn
      ? "Detail odpovědi"
      : "Poslední požadavek";
    activity.replaceChildren(node("p", "Načítám průběh…"));
    if (!dialog.open) dialog.showModal();
    if (latest && working) return render(live);
    try {
      const parts = await api<Part[]>(
        url + (turn ? "&turn=" + encodeURIComponent(turn) : ""),
      );
      if (current === generation) render(parts);
    } catch (error) {
      if (current === generation)
        activity.replaceChildren(
          node(
            "p",
            error instanceof Error ? error.message : "Průběh nelze načíst.",
          ),
        );
    }
  }
  element("open-tools").onclick = () => void show();
  return {
    show,
    update(todos: unknown, busy: boolean, parts: Part[]) {
      const next = JSON.stringify([todos, busy, parts]);
      if (snapshot === next) return;
      snapshot = next;
      working = busy;
      live = parts.filter((part) => part.type === "tool");
      const steps = Array.isArray(todos) ? todos.map(record) : [];
      progress.hidden = !steps.length;
      progress.textContent =
        "Plán " +
        steps.filter((step) => step.status === "completed").length +
        "/" +
        steps.length;
      plan.replaceChildren(
        ...steps.map((step) =>
          node(
            "p",
            (step.status === "completed"
              ? "✓ "
              : step.status === "inProgress"
                ? "● "
                : "○ ") + text(step.step),
          ),
        ),
      );
      if (dialog.open && latest) {
        if (busy) {
          generation++;
          render(live);
        } else void show();
      }
    },
  };
}
