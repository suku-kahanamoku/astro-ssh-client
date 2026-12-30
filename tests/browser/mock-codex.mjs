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
      text:
        i === 78
          ? "Dokončeno 78. Opravil jsem zobrazení fotografií v telefonu. Všechny testy proběhly úspěšně, ale zveřejnění se nepovedlo. Mám to zkusit znovu?"
          : "Dokončeno " + i,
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
    case "account/rateLimits/read":
      result = {
        rateLimits: { primary: { usedPercent: 22, windowDurationMins: 10080 } },
      };
      break;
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
    case "thread/name/set":
      thread.name = params.name;
      rows.find((row) => row.id === params.threadId).name = params.name;
      break;
    case "thread/delete":
      rows.splice(
        rows.findIndex((row) => row.id === params.threadId),
        1,
      );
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
      if (params.ephemeral && params.isolatedDynamicTools) {
        result = { thread: { ...thread, id: "brief" } };
        break;
      }
      result = {
        thread: { ...thread, turns: params.includeTurns ? turns : [] },
      };
      break;
    case "turn/start": {
      if (params.threadId === "brief") {
        const turn = { id: "voice", status: "completed", items: [] };
        result = { turn };
        send({
          method: "item/completed",
          params: {
            threadId: "brief",
            item: {
              type: "agentMessage",
              phase: "final_answer",
              text: "Fotky jsem opravil, ale nasazení nevyšlo. Mám to zkusit znovu?",
            },
          },
        });
        send({ method: "turn/completed", params: { threadId: "brief", turn } });
        break;
      }
      const turn = {
        id: "work" + turns.length,
        status: "inProgress",
        items: [
          {
            id: "u" + turns.length,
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
      send({
        method: "turn/plan/updated",
        params: {
          threadId: id,
          plan: [
            { step: "Analýza", status: "completed" },
            { step: "Úprava komponent", status: "inProgress" },
            { step: "Ověření", status: "pending" },
          ],
        },
      });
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
