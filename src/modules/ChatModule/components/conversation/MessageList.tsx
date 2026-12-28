import { useLayoutEffect, useRef, useCallback } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import type { Page } from "../../client/history";
import { messageKey } from "../../client/history";
import { Message } from "./Message";

type Props = {
  page?: Page;
  pending: boolean;
  error?: string;
  archived: boolean;
  following: boolean;
  loading: boolean;
  follow: (value: boolean) => void;
  older: () => Promise<void>;
  insert: (value: string) => void;
  show: (turn: string) => void;
};
export function MessageList({
  page,
  pending,
  error,
  archived,
  following,
  loading,
  follow,
  older,
  insert,
  show,
}: Props) {
  const log = useRef<HTMLDivElement>(null);
  const messages = page?.messages;
  const count = messages?.length ?? 0;
  const getKey = useCallback(
    (index: number) => messageKey(messages![index]),
    [messages],
  );
  const anchor = useRef<{ key: string; offset: number } | null>(null);
  const list = useVirtualizer({
    count,
    getScrollElement: () => log.current,
    estimateSize: () => 150,
    getItemKey: getKey,
    overscan: 5,
    gap: 12,
    paddingStart: page?.nextCursor ? 56 : 12,
    paddingEnd: 16,
  });
  const height = list.getTotalSize();
  const last = messages?.at(-1);
  async function loadOlder() {
    const first = list
      .getVirtualItems()
      .find((item) => item.end >= (log.current?.scrollTop ?? 0));
    if (first)
      anchor.current = {
        key: String(first.key),
        offset: first.start - (log.current?.scrollTop ?? 0),
      };
    follow(false);
    await older();
  }
  useLayoutEffect(() => {
    if (!log.current || !count) return;
    if (anchor.current && !loading) {
      const key = anchor.current.key;
      const index = messages!.findIndex((m) => messageKey(m) === key);
      if (index >= 0) {
        const offset = list.getOffsetForIndex(index, "start")?.[0];
        if (offset !== undefined)
          list.scrollToOffset(Math.max(0, offset - anchor.current.offset));
      }
      anchor.current = null;
    } else if (following && !loading) {
      log.current.scrollTop = log.current.scrollHeight;
    }
  }, [loading, following, count, last, height, list, messages]);
  return (
    <div
      ref={log}
      className="chat-log"
      id="chat-log"
      aria-label="Historie konverzace"
      tabIndex={0}
      onScroll={(e) => {
        const el = e.currentTarget;
        if (!anchor.current)
          follow(el.scrollHeight - el.scrollTop - el.clientHeight < 75);
      }}
    >
      {count ? (
        <div className="message-list" style={{ height }}>
          {page?.nextCursor && (
            <button
              className="btn btn-sm btn-ghost w-full"
              disabled={loading}
              onClick={() => void loadOlder()}
            >
              {loading ? "Načítám…" : "Načíst starší zprávy"}
            </button>
          )}
          {list.getVirtualItems().map((item) => (
            <div
              key={item.key}
              className="message-row"
              ref={list.measureElement}
              data-index={item.index}
              style={{ transform: "translateY(" + item.start + "px)" }}
            >
              <Message
                message={messages![item.index]}
                insert={insert}
                show={show}
                archived={archived}
              />
            </div>
          ))}
        </div>
      ) : (
        !error && (
          <p>
            {pending ? "Načítám historii…" : "Relace zatím neobsahuje zprávy."}
          </p>
        )
      )}
    </div>
  );
}
