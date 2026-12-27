import type { Project } from "../contracts";
import { node } from "./api";

const icons = {
  terminal: "M4 5h16v14H4z M7 9l3 3-3 3m6 0h4",
  sessions:
    "M20 15a2 2 0 0 1-2 2H9l-5 4V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2z M8 9h8m-8 4h5",
  preview: "M14 4h6v6m0-6-9 9m7-1v7H5V6h7",
};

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

function action(
  target: HTMLAnchorElement,
  label: string,
  icon: keyof typeof icons,
) {
  const wrapper = node("span", undefined, "tooltip tooltip-end");
  wrapper.dataset.tip = label;
  target.className = "btn btn-sm btn-square btn-ghost";
  target.setAttribute("aria-label", label);
  const namespace = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(namespace, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(namespace, "path");
  path.setAttribute("d", icons[icon]);
  svg.append(path);
  target.append(svg);
  wrapper.append(target);
  return wrapper;
}

export function projectActions(project: Project, managed: boolean) {
  const id = encodeURIComponent(project.id);
  const actions = node("div", undefined, "project-actions");
  const terminal = node("a");
  terminal.href = "/projects/" + id;

  const sessions = node("a");
  sessions.href = "/ai?project=" + id;

  const preview = node("a");
  const available =
    managed &&
    project.relative === "astro/" + project.name &&
    previews.has(project.name);
  if (available) {
    preview.href =
      "https://sorry-jako.eu/dev/" + encodeURIComponent(project.name) + "/";
    preview.target = "_blank";
    preview.rel = "noopener noreferrer";
  } else {
    preview.tabIndex = 0;
    preview.setAttribute("role", "link");
    preview.setAttribute("aria-disabled", "true");
  }

  actions.append(
    action(terminal, "Terminál", "terminal"),
    action(sessions, "AI relace projektu", "sessions"),
    action(
      preview,
      available ? "Zobrazit projekt" : "Webový náhled není k dispozici",
      "preview",
    ),
  );
  return actions;
}

export function projectChangeCount(files: number) {
  const tooltip = node(
    "span",
    undefined,
    "tooltip tooltip-end project-change-count",
  );
  tooltip.dataset.tip = "Nekomitnuté soubory";
  const count = node("span", undefined, "badge badge-sm badge-warning");
  count.append(
    node("span", "Nekomitnuté soubory ", "sr-only"),
    document.createTextNode(String(files)),
  );
  tooltip.append(count);
  return tooltip;
}
