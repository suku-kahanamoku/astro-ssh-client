import type { WorkspaceEvent } from "../api/workspace";
import type { ChatMessage, Detail } from "../workspace";
export type Page = Pick<Detail, "messages" | "nextCursor">;
export const messageKey = (m: ChatMessage) => m.info.role + ":" + m.info.id;

// Retain previously fetched pages only when they overlap the live window.
// Reuse unchanged objects so React can skip rendering their Markdown.
export function mergeLatest(previous: Page | undefined, latest: Page): Page {
  if (!previous) return latest;
  const first = latest.messages[0];
  const index =
    latest.nextCursor && first
      ? previous.messages.findIndex((m) => messageKey(m) === messageKey(first))
      : -1;
  const prefix = index > 0 ? previous.messages.slice(0, index) : [];
  const old = new Map(
    previous.messages.slice(Math.max(index, 0)).map((m) => [messageKey(m), m]),
  );
  const tail = latest.messages.map((m) => {
    const prior = old.get(messageKey(m));
    return prior &&
      (prior === m ||
        (prior.revision && prior.revision === m.revision) ||
        (!prior.revision && !m.revision && equivalent(prior, m)))
      ? prior
      : m;
  });
  return {
    messages: prefix.concat(tail),
    nextCursor: index >= 0 ? previous.nextCursor : latest.nextCursor,
  };
}

function equivalent(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every(
      (k) =>
        Object.hasOwn(b, k) && equivalent(Reflect.get(a, k), Reflect.get(b, k)),
    )
  );
}

export function prependPage(
  current: Page | undefined,
  older: Page,
  cursor: string,
) {
  if (current?.nextCursor !== cursor) return current;
  return {
    nextCursor: older.nextCursor,
    messages: older.messages.concat(current.messages),
  };
}

// A gap (e.g. after reconnect) requires a fresh snapshot, never guessed text.
export function appendDelta(
  detail: Detail,
  event: Extract<WorkspaceEvent, { type: "delta" }>,
): Detail | undefined {
  if (
    detail.session.id !== event.sessionId ||
    detail.activeTurnId !== event.turnId ||
    detail.status.type !== "busy"
  )
    return;
  const last = detail.messages.at(-1);
  if (last?.info.role === "user" && event.offset === 0) {
    return {
      ...detail,
      messages: [
        ...detail.messages,
        {
          info: { role: "assistant", id: event.turnId },
          parts: [{ type: "text", text: event.text, itemId: event.itemId }],
        },
      ],
    };
  }
  if (!last || last.info.id !== event.turnId || last.info.role !== "assistant")
    return;
  const parts = last.parts.slice();
  const index = parts.findIndex(
    (p) => p.itemId === event.itemId && p.type === "text",
  );
  const text = index < 0 ? "" : String(parts[index]?.text ?? "");
  if (event.offset > text.length) return;
  if (event.offset < text.length)
    return text.slice(event.offset, event.offset + event.text.length) ===
      event.text
      ? detail
      : undefined;
  const next = { type: "text", itemId: event.itemId, text: text + event.text };
  if (index < 0) parts.push(next);
  else parts[index] = next;
  return {
    ...detail,
    messages: [
      ...detail.messages.slice(0, -1),
      { ...last, revision: undefined, parts },
    ],
  };
}
