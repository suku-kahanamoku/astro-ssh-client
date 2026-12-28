#!/usr/bin/env node
import { createInterface } from "node:readline";
import { join } from "node:path";
const id = "019fa5dc-4fb9-7005-af34-fd33f0f79213";
const thread = {
  id,
  cwd: join(process.cwd(), "Žlutý projekt"),
  name: "Testovací chat",
  createdAt: 100,
  updatedAt: 500,
  status: { type: "idle" },
};
const rows = Array.from({ length: 105 }, (_, i) => ({
  ...thread,
  id: i ? id.slice(0, -4) + String(i).padStart(4, "0") : id,
  name: i ? "Pokus " + i : thread.name,
  updatedAt: 500 - i,
}));
const turns = Array.from({ length: 80 }, (_, i) => ({
  id: "turn" + i,
  status: "completed",
  items: [
    { type: "userMessage", id: "u" + i, content: [{ text: "Zadání " + i }] },
    {
      type: "agentMessage",
      id: "a" + i,
      text: "Dokončeno " + i,
      phase: "final_answer",
    },
  ],
}));
const send = (obj) => console.log(JSON.stringify(obj));
for await (const line of createInterface({ input: process.stdin })) {
  const req = JSON.parse(line);
  if (!req.id) continue;
  let result = {};
  const params = req.params;
  switch (req.method) {
    case "account/read":
      result = { account: { type: "chatgpt" } };
      break;
    case "model/list":
      result = {
        data: [
          {
            model: "demo",
            displayName: "Demo",
            defaultReasoningEffort: "high",
            supportedReasoningEfforts: [{ reasoningEffort: "high" }],
          },
        ],
      };
      break;
    case "thread/list": {
      const offset = Number(params.cursor || 0);
      result = {
        data: rows.slice(offset, offset + 100),
        nextCursor: offset + 100 < rows.length ? String(offset + 100) : null,
      };
      break;
    }
    case "thread/turns/list": {
      const offset = Number(params.cursor || 0);
      result = {
        data: [...turns].reverse().slice(offset, offset + params.limit),
        nextCursor:
          offset + params.limit < turns.length
            ? String(offset + params.limit)
            : null,
      };
      break;
    }
    case "thread/read":
    case "thread/resume":
    case "thread/start":
      result = {
        thread: { ...thread, turns: params.includeTurns ? turns : [] },
      };
      break;
    case "turn/start": {
      const turn = {
        id: "work",
        status: "inProgress",
        items: [
          {
            id: "u80",
            type: "userMessage",
            content: [{ text: params.input[0].text }],
          },
          { type: "agentMessage", id: "live", text: "", phase: "commentary" },
        ],
      };
      thread.status.type = "active";
      turns.push(turn);
      result = { turn };
      send({ method: "turn/started", params: { threadId: id, turn } });
      for (let i = 0; i < 60; i++)
        setTimeout(
          () => {
            const delta = i ? "!" : "Pracuji";
            turn.items[1].text += delta;
            send({
              method: "item/agentMessage/delta",
              params: { threadId: id, turnId: turn.id, itemId: "live", delta },
            });
          },
          750 + i * 40,
        );
      setTimeout(() => {
        turn.items.push({
          id: "final",
          type: "agentMessage",
          text: "Hotový výsledek",
          phase: "final_answer",
        });
        turn.status = "completed";
        thread.status.type = "idle";
        send({ method: "turn/completed", params: { turn, threadId: id } });
      }, 3500);
      break;
    }
  }
  send({ id: req.id, result });
}
