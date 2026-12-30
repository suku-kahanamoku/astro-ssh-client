import { Copy, RotateCcw, ListTree, SquareTerminal } from "lucide-react";
import { ReadButton } from "../../../VoiceModule/Voice";
import { memo, useMemo } from "react";
import MarkdownIt from "markdown-it";
import type { ChatMessage } from "../../../CoreModule/contracts";
import { toast } from "../../../UIModule/providers/notifications";
import { Activity, text, record, type Part } from "../activity/Activity";

const md = new MarkdownIt({ html: false, linkify: true });
md.renderer.rules.image = (tokens, i) =>
  md.utils.escapeHtml(tokens[i]?.content ?? "Obrázek");
md.renderer.rules.link_open = (tokens, i, options, _, renderer) => {
  tokens[i].attrSet("target", "_blank");
  tokens[i].attrSet("rel", "noopener noreferrer");
  return renderer.renderToken(tokens, i, options);
};
for (const name of ["fence", "code_block"]) {
  const render = md.renderer.rules[name]!;
  md.renderer.rules[name] = (...args) =>
    '<button type="button" class="copy-code">Kopírovat</button>' +
    render(...args);
}

const time = new Intl.DateTimeFormat("cs-CZ", {
  hour: "2-digit",
  minute: "2-digit",
});
async function copy(value: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success("Zkopírováno.", { id: "clipboard" });
  } catch {
    toast.error("Kopírování selhalo.");
  }
}

function Markdown({ value }: { value: string }) {
  const html = useMemo(() => ({ __html: md.render(value) }), [value]);
  return (
    <div
      dangerouslySetInnerHTML={html}
      onClick={(e) => {
        if (
          e.target instanceof HTMLButtonElement &&
          e.target.matches(".copy-code")
        )
          void copy(e.target.nextElementSibling?.textContent ?? "");
      }}
    />
  );
}
export function messageText(message: ChatMessage) {
  return message.parts
    .filter((p) => p.type === "text")
    .map((p) => text(p.text))
    .join("\n\n");
}
function Content({ part, user }: { part: Part; user: boolean }) {
  const value = text(part.text);
  switch (part.type) {
    case "text":
      return user ? (
        <p className="workspace-prompt-text">{value}</p>
      ) : (
        <Markdown value={value} />
      );
    case "tool":
      return <Activity part={part} />;
    case "reasoning":
      return (
        <details>
          <summary>Uvažování</summary>
          <pre>{value}</pre>
        </details>
      );
    default: {
      const title =
        part.type === "file"
          ? "Příloha · " + text(part.filename ?? part.mime)
          : part.type === "step-start"
            ? "Začátek kroku"
            : part.type === "step-finish"
              ? "Dokončený krok"
              : text(part.type) || "Detail";
      return (
        <details>
          <summary>{title}</summary>
          <pre>{JSON.stringify(part, null, 2)}</pre>
        </details>
      );
    }
  }
}
type Props = {
  message: ChatMessage;
  insert: (value: string) => void;
  show: (turn: string) => void;
  archived: boolean;
};
export const Message = memo(function Message({
  message,
  insert,
  show,
  archived,
}: Props) {
  const { info, parts } = message;
  const user = info.role === "user";
  const content = messageText(message);
  const login =
    /401|unauthorized|sign in|not authenticated|authentication required/i.test(
      text(record(record(info.error).data).message),
    );
  return (
    <>
      {parts.length > 0 && (
        <article
          className="workspace-message"
          data-role={info.role}
          data-message-id={info.id}
        >
          <div className="workspace-message-label">
            {!user && (
              <span className="agent-avatar">
                <SquareTerminal size={17} aria-hidden />
              </span>
            )}
            <span>
              {user ? "Ty" : info.modelID ? "Codex · " + info.modelID : "Codex"}
            </span>
            {!!info.time?.created && (
              <time>{time.format(info.time.created)}</time>
            )}
          </div>
          {parts.map((part, i) => (
            <Content key={i} part={part} user={user} />
          ))}
          <div className="message-actions">
            {!user && content && <ReadButton message={message} />}
            {content && (
              <button
                type="button"
                title="Kopírovat"
                aria-label="Kopírovat"
                onClick={() => void copy(content)}
              >
                <Copy size={16} />
              </button>
            )}
            {user && content && !archived && (
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                aria-label="Použít znovu"
                title="Použít znovu"
                onClick={() => insert(content)}
              >
                <RotateCcw size={16} />
              </button>
            )}
            {!user && !archived && (
              <button
                type="button"
                title="Průběh"
                aria-label="Průběh"
                onClick={() => show(info.id)}
              >
                <ListTree size={17} />
              </button>
            )}
          </div>
        </article>
      )}
      {!!info.error && (
        <aside className="workspace-action">
          {login && (
            <>
              <p>Přihlášení k OpenAI vypršelo.</p>
              <button
                className="link"
                onClick={() => {
                  document.getElementById("openai-start")?.click();
                  document
                    .getElementById("openai")
                    ?.scrollIntoView({ block: "center" });
                }}
              >
                Obnovit přihlášení k ChatGPT
              </button>
            </>
          )}
          <details>
            <summary>Chyba Codex</summary>
            <pre>{JSON.stringify(info.error, null, 2)}</pre>
          </details>
        </aside>
      )}
    </>
  );
});
