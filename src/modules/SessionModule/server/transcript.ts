import type { ChatMessage, Session } from "../../CoreModule/contracts";
import type { Fields } from "../../CodexModule/server/codex";
export function asSession(thread: Fields): Session {
  return {
    id: thread.id,
    directory: thread.cwd,
    title:
      thread.name ||
      thread.preview?.trim().slice(0, 100) ||
      "Nová relace Codex",
    time: {
      created: thread.createdAt * 1000,
      updated: thread.updatedAt * 1000,
    },
  };
}
export function busy(thread: Fields) {
  return (
    thread.status?.type === "active" ||
    thread.turns?.at(-1)?.status === "inProgress"
  );
}
export function asPart(item: Fields): Record<string, unknown> {
  switch (item.type) {
    case "userMessage":
      return {
        type: "text",
        text: item.content
          .map((s: Fields) => s.text ?? s.path ?? s.name ?? s.type)
          .join("\n"),
      };
    case "plan":
      return { type: "text", text: item.text };
    case "reasoning":
      return { type: "reasoning", text: (item.summary ?? []).join("\n") };
    case "commandExecution":
      return {
        type: "tool",
        tool: "Terminál",
        state: {
          title: item.command,
          status: item.status,
          output: item.aggregatedOutput,
          exitCode: item.exitCode,
          cwd: item.cwd,
        },
      };
    case "fileChange":
      return {
        type: "tool",
        tool: "Úpravy souborů",
        state: { status: item.status, changes: item.changes },
      };
    default:
      return {
        type: "tool",
        tool: item.tool ?? item.type,
        state: {
          status: item.status,
          server: item.server,
          result: item.result,
          error: item.error,
        },
      };
  }
}
function finalItems(items: Fields[], status: unknown) {
  const answers = items.filter(
    (item) => item.type === "agentMessage" && item.phase === "final_answer",
  );
  if (answers.length) return answers;
  if (status === "interrupted" || status === "failed") return [];

  // Older providers omit phases. Only a text message after the last activity
  // can stand in for the final answer.
  const last = items.at(-1);
  return last?.type === "agentMessage" && last.phase == null ? [last] : [];
}

export function chatMessages(
  thread: Fields,
  streaming?: ReadonlyMap<string, string>,
  limit?: number,
  before?: string,
) {
  const groups: ChatMessage[][] = [];
  let count = 0;
  // Only materialize the latest turns for live refreshes. An extra
  // message tells the caller whether an older page exists.
  const turns = thread.turns ?? [];
  let seeking = !!before;
  for (let i = turns.length - 1; i >= 0; i--) {
    const turn = turns[i];
    if (seeking) {
      if (
        turn.id !== before &&
        !turn.items.some(
          (item: Fields) => item.type === "userMessage" && item.id === before,
        )
      )
        continue;
      seeking = false;
    }
    const messages: ChatMessage[] = [];
    const assistant: ChatMessage = {
      info: {
        id: turn.id,
        role: "assistant",
        time: { created: (turn.startedAt ?? thread.createdAt) * 1000 },
      },
      parts: [],
    };
    for (const item of turn.items) {
      if (item.type === "userMessage") {
        messages.push({
          info: {
            id: item.id,
            role: "user",
            time: { created: item.startedAtMs ?? assistant.info.time?.created },
          },
          parts: [asPart(item)],
        });
      }
    }
    const items = turn.items.filter(
      (item: Fields) => item.type !== "userMessage",
    );
    const working = turn.status === "inProgress";
    assistant.parts = (
      working ? items : finalItems(items, turn.status)
    ).flatMap((item: Fields) => {
      const text =
        working && item.type === "agentMessage"
          ? (streaming?.get(item.id) ?? item.text)
          : item.text;
      if (item.type === "agentMessage")
        return typeof text === "string" && text.trim()
          ? [
              {
                type: "text",
                text,
                ...(working && item.id ? { itemId: item.id } : {}),
              },
            ]
          : [];
      return [asPart(item)];
    });
    if (turn.error)
      assistant.info.error = { data: { message: turn.error.message } };
    if (assistant.parts.length || turn.error) messages.push(assistant);
    groups.push(messages);
    const cursor = before
      ? messages.findIndex((m) => m.info.id === before)
      : -1;
    count += cursor < 0 ? messages.length : cursor;
    if (limit && count > limit) break;
  }
  return groups.reverse().flat();
}
