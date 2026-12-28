import { WorkspaceError } from "../../../CoreModule/contracts";
import type { codex } from "../../../CodexModule/server/codex";
import type { CodexThread } from "../../../CodexModule/server/protocol";
import { chatMessages } from "../transcript";

type Turn = NonNullable<CodexThread["turns"]>[number];
type Page = { limit: number; before?: string };

// Codex pages by turn, the HTTP API by visible message. A turn can contain
// several prompts, no final answer or an interrupted generation.
export function turnRepository(call: typeof codex.call) {
  const cursors = new Map<string, string>();
  function remember(key: string, cursor: string) {
    cursors.set(key, cursor);
    if (cursors.size > 1024) cursors.delete(cursors.keys().next().value!);
  }
  async function collect(thread: CodexThread, page: Page, initial?: string) {
    const turns: Turn[] = [];
    const seen = new Set<string>();
    let cursor = initial,
      seeking = !!page.before,
      visible = 0;
    do {
      const result = await call("thread/turns/list", {
        threadId: thread.id,
        sortDirection: "desc",
        itemsView: "full",
        limit: Math.min(page.limit + 1, 32),
        cursor,
      });
      if (!Array.isArray(result.data))
        throw new WorkspaceError(502, "Neplatná stránka historie.");
      for (const turn of result.data as Turn[]) {
        const messages = chatMessages({ ...thread, turns: [turn] });
        if (seeking) {
          const index = messages.findIndex((m) => m.info.id === page.before);
          if (index < 0) continue;
          visible += index;
          seeking = false;
        } else visible += messages.length;
        turns.push(turn);
        if (cursor)
          for (const m of messages)
            remember(thread.id + "/" + m.info.id, cursor);
        if (visible > page.limit) break;
      }
      if (!result.nextCursor || visible > page.limit) break;
      if (seen.has(result.nextCursor) || cursor === result.nextCursor)
        throw new WorkspaceError(502, "Neplatné stránkování historie.");
      cursor = result.nextCursor;
      seen.add(result.nextCursor);
    } while (cursor);
    return seeking ? undefined : turns.reverse();
  }
  return async (thread: CodexThread, page: Page) => {
    const key = thread.id + "/" + page.before;
    const cursor = page.before ? cursors.get(key) : undefined;
    if (cursor) {
      // A rebuilt Codex index can invalidate an opaque cursor.
      try {
        const turns = await collect(thread, page, cursor);
        if (turns) return turns;
      } catch (error) {
        if (!(error instanceof WorkspaceError && error.status === 502))
          throw error;
      }
      cursors.delete(key);
    }
    return (await collect(thread, page)) ?? [];
  };
}
