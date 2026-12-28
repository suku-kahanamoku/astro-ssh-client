import { Drawer } from "vaul";
import { useState, useEffect } from "react";
import { SquareTerminal, X } from "lucide-react";
import { api } from "../../../CoreModule/client/api";
import { Notice } from "../../../UIModule/components/Notice";
import { errorText } from "../../../UIModule/providers/notifications";
import { Activity, text, type Part } from "./Activity";

type Props = {
  url: string;
  project: string;
  turn: string;
  live?: Part[];
  steps: Part[];
  close: () => void;
};
export default function ToolDrawer({
  url,
  project,
  turn,
  live,
  steps,
  close,
}: Props) {
  const [history, setHistory] = useState<Part[]>();
  const [error, setError] = useState<string>();
  const latest = !turn;
  const streaming = latest && !!live;
  useEffect(() => {
    setHistory(undefined);
    setError(undefined);
    if (streaming) return;
    const controller = new AbortController();
    api<Part[]>(
      url + (turn ? "&turn=" + encodeURIComponent(turn) : ""),
      undefined,
      controller.signal,
    )
      .then(setHistory)
      .catch((e) => {
        if (!controller.signal.aborted) setError(errorText(e));
      });
    return () => controller.abort();
  }, [streaming, url, turn]);
  const parts = streaming ? live?.filter((p) => p.type === "tool") : history;
  return (
    <Drawer.Root
      direction="right"
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
      autoFocus
    >
      <Drawer.Portal>
        <Drawer.Overlay className="workspace-overlay" />
        <Drawer.Content id="developer-tools" aria-describedby={undefined}>
          <div className="panel-heading">
            <Drawer.Title id="tools-title">
              {latest ? "Poslední požadavek" : "Detail odpovědi"}
            </Drawer.Title>
            <Drawer.Close className="btn btn-sm btn-ghost" aria-label="Zavřít">
              <X size={18} />
            </Drawer.Close>
          </div>
          {project && (
            <a
              className="btn btn-outline btn-sm"
              id="project-terminal"
              href={"/projects/" + encodeURIComponent(project)}
              target="_blank"
              rel="noopener"
            >
              <SquareTerminal size={16} />
              Otevřít terminál ↗
            </a>
          )}
          {latest && (
            <div id="tools-plan">
              {steps.map((step, i) => (
                <p key={i}>
                  {step.status === "completed"
                    ? "✓ "
                    : step.status === "inProgress"
                      ? "● "
                      : "○ "}
                  {text(step.step)}
                </p>
              ))}
            </div>
          )}
          <div id="tools-activity" data-vaul-no-drag="">
            <Notice error={error} />
            {parts ? (
              parts.length ? (
                parts.map((part, index) => <Activity part={part} key={index} />)
              ) : (
                <p>Žádné zaznamenané příkazy ani změny souborů.</p>
              )
            ) : (
              !error && <p>Načítám průběh…</p>
            )}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
