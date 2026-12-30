import { SessionControls } from "./SessionControls";
import { useState, useEffect, type RefObject } from "react";
import { themeConfig } from "../../../UIModule/config/theme";
import { Folder, PanelRight, X, Sun, Moon, Eclipse } from "lucide-react";
import type { ChatMessage, Detail } from "../../../CoreModule/contracts";
import { VoiceActions } from "../../../VoiceModule/Voice";
import type { Part } from "../activity/Activity";

export type SessionActions = {
  project: string;
  refresh: () => void;
  latest?: ChatMessage;
  steps: Part[];
  openTools: () => void;
};

type Props = SessionActions & {
  usage: string;
  data?: Pick<Detail, "session" | "archived">;
  menu: RefObject<HTMLDialogElement | null>;
  voice: RefObject<HTMLDialogElement | null>;
};

export function SessionDrawer({
  menu,
  usage,
  project,
  refresh,
  voice,
  data,
  latest,
  steps,
  openTools,
}: Props) {
  const [selected, setSelected] = useState("");
  useEffect(() => {
    const root = document.documentElement;
    const sync = () =>
      setSelected(
        root.hasAttribute("data-oled")
          ? "oled"
          : root.dataset.themeMode || "light",
      );
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(root, {
      attributeFilter: ["data-oled", "data-theme-mode"],
    });
    return () => observer.disconnect();
  }, []);
  const closeMenu = () => menu.current?.close();
  return (
    <dialog
      className="session-sheet"
      ref={menu}
      aria-labelledby="workspace-title"
      onClick={(event) => {
        if (event.target === event.currentTarget) closeMenu();
      }}
    >
      <div className="session-sheet-content">
        <div className="session-sheet-head">
          <span className="workspace-eyebrow">
            {data?.archived ? "Archiv" : "Detail relace"}
          </span>
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-circle"
            aria-label="Zavřít možnosti relace"
            onClick={closeMenu}
          >
            <X size={19} />
          </button>
        </div>
        <h1 id="workspace-title">
          {data?.session.title || "Relace bez názvu"}
        </h1>
        <p id="workspace-description">
          <Folder size={16} aria-hidden />
          {data?.session.directory}
        </p>
        <p className="mt-2 text-sm">{usage}</p>
        <div className="session-actions">
          <VoiceActions dialog={voice} close={closeMenu} latest={latest} />
          <button
            className="btn btn-ghost btn-sm"
            type="button"
            id="open-tools"
            disabled={!data}
            aria-haspopup="dialog"
            onClick={() => {
              closeMenu();
              openTools();
            }}
          >
            <PanelRight size={17} aria-hidden />
            Nástroje
          </button>
          {data && (
            <SessionControls
              id={data.session.id}
              title={data.session.title}
              project={project}
              description={data.session.directory}
              refresh={refresh}
              closeMenu={closeMenu}
            />
          )}
          {!!steps.length && (
            <span id="plan-progress">
              Plán {steps.filter((s) => s.status === "completed").length}/
              {steps.length}
            </span>
          )}
        </div>
        <div className="session-theme" role="group" aria-label="Barevný motiv">
          {(
            [
              ["light", "Světlý", Sun],
              ["dark", "Tmavý", Moon],
              ["oled", "OLED", Eclipse],
            ] as const
          ).map(([key, label, Icon]) => (
            <button
              type="button"
              aria-pressed={selected === key}
              key={key}
              onClick={() =>
                document.dispatchEvent(
                  new CustomEvent("workspace-theme", {
                    detail: themeConfig[key].name,
                  }),
                )
              }
            >
              <Icon size={16} />
              {label}
            </button>
          ))}
        </div>
      </div>
    </dialog>
  );
}
