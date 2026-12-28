import type { ChatMessage, Detail } from "../../CoreModule/contracts";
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
    return prior && JSON.stringify(prior) === JSON.stringify(m) ? prior : m;
  });
  return {
    messages: prefix.concat(tail),
    nextCursor: index >= 0 ? previous.nextCursor : latest.nextCursor,
  };
}
