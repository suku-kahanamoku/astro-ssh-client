import test from "node:test";
import assert from "node:assert/strict";
import { mergeLatest } from "../src/modules/ChatModule/client/history";
import { chatMessages } from "../src/modules/SessionModule/server/transcript";
import type { ChatMessage } from "../shared/workspace";

function message(id: string, text = id): ChatMessage {
  return { info: { id, role: "assistant" }, parts: [{ type: "text", text }] };
}
test("Live updates retain loaded pages and replace only changed messages", () => {
  const previous = {
    nextCursor: "a",
    messages: [message("a"), message("b"), message("c", "partial")],
  };
  const merged = mergeLatest(previous, {
    nextCursor: "b",
    messages: [message("b"), message("c", "complete"), message("d")],
  });
  assert.equal(merged.nextCursor, "a");
  assert.deepEqual(
    merged.messages.map((m) => m.info.id),
    ["a", "b", "c", "d"],
  );
  assert.equal(merged.messages[1], previous.messages[1]);
  assert.equal(merged.messages[2].parts[0].text, "complete");
});
test("A disjoint refresh starts a new page instead of silently joining across a gap", () => {
  const latest = { nextCursor: "e", messages: [message("e")] };
  assert.deepEqual(
    mergeLatest({ nextCursor: null, messages: [message("a")] }, latest),
    latest,
  );
});
test("Bounded history preserves user, steer and final answer order with a look-behind message", () => {
  const turns = Array.from({ length: 100 }, (_, i) => ({
    id: "turn" + i,
    items: [
      { type: "userMessage", id: "u" + i, content: [{ text: "prompt" }] },
      { type: "userMessage", id: "s" + i, content: [{ text: "steer" }] },
      { type: "agentMessage", phase: "final_answer", text: "answer" },
    ],
  }));
  const bounded = chatMessages({ turns }, undefined, 40);
  assert.ok(bounded.length > 40 && bounded.length <= 43);
  assert.deepEqual(bounded.slice(-40), chatMessages({ turns }).slice(-40));
  assert.deepEqual(
    bounded.slice(-3).map((m) => m.info.id),
    ["u99", "s99", "turn99"],
  );
});

test("Web and Android keep the entire previous window when a turn shifts the latest 40 messages", () => {
  const batch = (start: number) =>
    Array.from({ length: 40 }, (_, i) => message(String(i + start)));
  const old = { messages: [...batch(1), ...batch(41)], nextCursor: null };
  const page = mergeLatest(old, { messages: batch(43), nextCursor: "43" });
  assert.deepEqual(
    page.messages.map((message) => message.info.id),
    Array.from({ length: 82 }, (_, i) => String(i + 1)),
  );
  assert.equal(page.nextCursor, null);
});
