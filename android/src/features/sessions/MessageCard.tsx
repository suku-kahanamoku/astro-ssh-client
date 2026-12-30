import type { Reader } from "../../../../shared/business/speech";
import { memo, useState } from "react";
import { View } from "react-native";
import type { Message } from "../../core/contracts";
import { Action, Copy, Surface } from "../../ui/components";

const text = (value: unknown): string =>
  typeof value === "string" ? value : "";

function Expandable({ title, value }: { title: string; value: unknown }) {
  const [open, setOpen] = useState(false);
  return (
    <View style={{ gap: 5 }}>
      <Action
        label={title}
        secondary
        onPress={() => setOpen(!open)}
        accessibilityState={{ expanded: open }}
      />
      {open && (
        <Copy selectable style={{ fontFamily: "monospace", fontSize: 13 }}>
          {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
        </Copy>
      )}
    </View>
  );
}

/** Selectable Markdown source with monospaced fence contents; no remote HTML. */
function MessageBody({ value }: { value: string }) {
  return (
    <>
      {value.split(/(```[\s\S]*?```)/g).map(
        (part, i) =>
          part &&
          (part.startsWith("```") ? (
            <Surface key={i}>
              <Copy
                selectable
                style={{ fontFamily: "monospace", fontSize: 13 }}
              >
                {part.replace(/^```[^\n]*\n?/, "").replace(/```$/, "")}
              </Copy>
            </Surface>
          ) : (
            <Copy key={i} selectable>
              {part}
            </Copy>
          )),
      )}
    </>
  );
}

export const MessageCard = memo(function MessageCard({
  message,
  reader,
}: {
  message: Message;
  reader: Reader;
}) {
  const info = message.info;
  return (
    <Surface style={{ gap: 8 }}>
      <Copy muted style={{ fontWeight: "800", fontSize: 13 }}>
        {info.role === "user"
          ? "Ty"
          : `Codex${info.modelID ? " · " + info.modelID : ""}`}
      </Copy>
      {message.parts.map((part, i) => {
        const id = text(part.id) || String(i);
        if (part.type === "text")
          return text(part.text) ? (
            <MessageBody key={id} value={text(part.text)} />
          ) : null;
        if (part.type === "reasoning")
          return (
            <Expandable key={id} title="Uvažování" value={text(part.text)} />
          );
        if (part.type === "tool") {
          const state = part.state as Record<string, unknown> | undefined;
          return (
            <Expandable
              key={id}
              title={[
                text(part.tool) || "Nástroj",
                text(state?.status),
                text(state?.title),
              ]
                .filter(Boolean)
                .join(" · ")}
              value={state}
            />
          );
        }
        return (
          <Expandable
            key={id}
            title={
              text(part.type) === "file"
                ? `Příloha · ${text(part.filename) || text(part.mime)}`
                : text(part.type) || "Detail"
            }
            value={part}
          />
        );
      })}
      {info.role === "assistant" &&
        !info.error &&
        message.parts.some((p) => p.type === "text") && (
          <>
            <Action
              secondary
              label="Přehrát stručně"
              onPress={() => reader.play(message, true)}
            />
            <Action
              secondary
              label="Přehrát"
              onPress={() => reader.play(message)}
            />
          </>
        )}
      {Boolean(info.error) && (
        <Expandable title="Chyba Codex" value={info.error} />
      )}
    </Surface>
  );
});
