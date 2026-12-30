import { Check, ChevronDown, Circle, LoaderCircle } from "lucide-react";
import { text, type Part } from "../activity/Activity";

export function AgentProgress({ steps }: { steps: Part[] }) {
  const done = steps.filter((s) => s.status === "completed").length;
  const current = steps.find((s) => s.status === "inProgress");
  return (
    <details className="agent-progress">
      <summary>
        <strong>Agent pracuje</strong>
        <span>{text(current?.step)}</span>
        <progress aria-label="Hotové kroky" max={steps.length} value={done} />
        {done}/{steps.length}
        <ChevronDown size={16} />
      </summary>
      <ol>
        {steps.map((s, i) => {
          const Icon =
            s.status === "completed"
              ? Check
              : s.status === "inProgress"
                ? LoaderCircle
                : Circle;
          return (
            <li key={i} data-state={s.status}>
              <Icon size={15} aria-hidden />
              <span className="sr-only">
                {s.status === "completed"
                  ? "Hotovo"
                  : s.status === "inProgress"
                    ? "Probíhá"
                    : "Čeká"}
              </span>
              {text(s.step)}
            </li>
          );
        })}
      </ol>
    </details>
  );
}
