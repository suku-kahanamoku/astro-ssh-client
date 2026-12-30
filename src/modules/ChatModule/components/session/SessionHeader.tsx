import { useQuery } from "@tanstack/react-query";
import { queries } from "../../../CoreModule/queries/client";
import { api } from "../../../CoreModule/client/api";
import { sessionPath } from "../../../../../shared/api/workspace";
import {
  usageLabel,
  type ChatUsage,
} from "../../../../../shared/business/usage";
import { AgentProgress } from "./AgentProgress";
import { useRef } from "react";
import { ArrowLeft, MoreHorizontal } from "lucide-react";
import { VoiceControls } from "../../../VoiceModule/Voice";
import type { Detail } from "../../../CoreModule/contracts";
import { SessionDrawer, type SessionActions } from "./SessionDrawer";
import "../../styles/session-header.css";

type Props = SessionActions & {
  data?: Pick<Detail, "status" | "session" | "archived">;
  active: boolean;
  working: boolean;
};

export function SessionHeader({ data, active, working, ...actions }: Props) {
  const id = data?.session.id;
  const usage = useQuery(
    {
      queryKey: ["chat-usage", id, actions.project, working],
      enabled: !!id,
      queryFn: ({ signal }) =>
        api<ChatUsage>(
          sessionPath(id!, actions.project, "usage"),
          undefined,
          signal,
        ),
      staleTime: 0,
      refetchInterval: working ? 30000 : 60000,
      retry: false,
    },
    queries,
  );
  const label = usageLabel(usage.data);
  const menu = useRef<HTMLDialogElement>(null);
  const voice = useRef<HTMLDialogElement>(null);
  const state = !data
    ? "Načítám…"
    : data.status.type === "retry"
      ? "Opakuje se"
      : working
        ? "Běží"
        : active
          ? "Čeká na spuštění"
          : "Neaktivní";
  return (
    <div className="session-head">
      <div className="session-bar">
        <a href="/ai" aria-label="Všechny AI relace" title="Všechny AI relace">
          <ArrowLeft size={17} aria-hidden />
          <span>Všechny AI relace</span>
        </a>
        <strong className="session-title" title={data?.session.title}>
          {data?.session.title || "Relace bez názvu"}
        </strong>
        <span
          className="session-credits"
          title={label.full}
          aria-label={label.full}
        >
          {usage.isLoading ? "…" : label.short}
        </span>
        <span
          id="session-status"
          role="status"
          title={state}
          data-active={active}
        >
          <i aria-hidden="true" />
          <span>{state}</span>
        </span>
        <button
          type="button"
          className="btn btn-ghost btn-circle btn-sm"
          aria-label="Možnosti relace"
          aria-haspopup="dialog"
          id="session-options"
          onClick={() => menu.current?.showModal()}
        >
          <MoreHorizontal size={22} aria-hidden />
        </button>
      </div>
      {working && actions.steps.length > 0 && (
        <AgentProgress steps={actions.steps} />
      )}
      <VoiceControls dialog={voice} />
      <SessionDrawer
        usage={usage.isLoading ? "Načítám limit účtu…" : label.full}
        menu={menu}
        voice={voice}
        data={data}
        {...actions}
      />
    </div>
  );
}
