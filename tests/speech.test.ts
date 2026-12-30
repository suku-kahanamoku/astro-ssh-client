import test from "node:test";
import assert from "node:assert/strict";
import { Reader, narration, settings } from "../shared/business/speech";
import type { Detail, ChatMessage } from "../shared/workspace";

function message(id: string, text: string): ChatMessage {
  return { info: { role: "assistant", id }, parts: [{ type: "text", text }] };
}
function snapshot(id: string, text: string, busy = false) {
  return {
    messages: [message(id, text)],
    status: { type: busy ? "busy" : "idle" },
  } as Detail;
}
const flush = () => new Promise((resolve) => setImmediate(resolve));
function fixture() {
  const spoken: string[] = [],
    sent: string[] = [];
  let listens = 0;
  const reader = new Reader(
    {
      speak: async (text) => {
        spoken.push(text);
      },
      listen: async () => (++listens === 1 ? "Dotaz" : ""),
      reply: async ({ question }) => {
        sent.push(question);
        return "Odpověď.";
      },
      available: () => true,
    },
    () => {},
  );
  reader.options = { mode: "live", rate: 1, voice: "" };
  reader.observe(snapshot("old", "Historie."));
  return { reader, spoken, sent };
}
test("Speech excludes tools, reasoning, Markdown code and credentials", () => {
  const msg = message(
    "a",
    "**Ahoj** [světe](https://test.cz).\n```sh\nsecret\n```\nHeslo: 12345\n`rm`",
  );
  msg.parts.push(
    { type: "tool", text: "výpis" },
    { type: "reasoning", text: "myšlenka" },
  );
  assert.equal(narration(msg), "Ahoj světe. skryto");
  assert.equal(
    narration(message("a", "Úvod.\n```bash\nrozpracováno")),
    "Úvod.",
  );
  assert.equal(settings("bad").mode, "off");
});
test("Live sentences are delivered once, with a final replacement", async () => {
  const { reader, spoken } = fixture();
  reader.observe(snapshot("a", "Začínám. Te", true));
  reader.observe(snapshot("a", "Začínám. Testuji. Je", true));
  reader.observe(snapshot("a", "Dokončeno."));
  reader.observe(snapshot("a", "Dokončeno."));
  await flush();
  assert.deepEqual(spoken, ["Začínám.", "Testuji.", "Dokončeno."]);
});
test("Stop cancels queued speech and suppresses further deltas of this turn", async () => {
  const { reader, spoken } = fixture();
  reader.observe(snapshot("a", "Jedna. D", true));
  reader.observe(snapshot("a", "Jedna. Dva. T", true));
  reader.stop();
  reader.observe(snapshot("a", "Finále."));
  await flush();
  assert.deepEqual(spoken, ["Jedna."]);
});
test("Conversation speaks independently of chat updates", async () => {
  const { reader, spoken, sent } = fixture();
  reader.start();
  reader.observe(snapshot("a", "Chat.", true));
  await flush();
  assert.deepEqual(spoken, ["Odpověď."]);
  assert.deepEqual(sent, ["Dotaz"]);
  assert.ok(!reader.state.conversation);
});
test("Long messages split and manual playback works with auto off", async () => {
  const { reader, spoken } = fixture();
  reader.options.mode = "off";
  reader.observe(snapshot("a", "Ticho."));
  reader.play(message("a", "x".repeat(1201)));
  await flush();
  assert.deepEqual(
    spoken.map((s) => s.length),
    [500, 500, 201],
  );
});
test("Stopping while listening prevents late recognition from submitting", async () => {
  let finish: (value: string) => void = () => {};
  const sent: string[] = [];
  const reader = new Reader(
    {
      speak: async () => {},
      listen: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
      reply: async ({ question }) => {
        sent.push(question);
        return "Odpověď.";
      },
      available: () => true,
    },
    () => {},
  );
  reader.start();
  reader.stop();
  finish("Pozdní přepis");
  await flush();
  assert.deepEqual(sent, []);
});
test("Final mode skips deltas and bounds local AI requests", async () => {
  const { reader, spoken } = fixture();
  reader.options = { mode: "final", voice: "ai", rate: 1 };
  reader.observe(snapshot("a", "Pracuji. Moment", true));
  assert.equal(spoken.length, 0);
  reader.observe(snapshot("a", "x".repeat(300)));
  await flush();
  assert.deepEqual(
    spoken.map((s) => s.length),
    [140, 140, 20],
  );
});

test("Conversation resumes with its own history and discards it on stop", async () => {
  const lengths: number[] = [];
  let calls = 0;
  const reader = new Reader(
    {
      listen: async () => (++calls % 3 ? "Dotaz" : ""),
      available: () => true,
      speak: async () => {},
      context: () => "Session",
      reply: async ({ context, history, brief }) => {
        assert.equal(context, "Session");
        assert.ok(brief);
        lengths.push(history.length);
        return "Ano.";
      },
    },
    () => {},
  );
  reader.start();
  await flush();
  reader.start();
  await flush();
  assert.deepEqual(lengths, [0, 1, 0, 1]);
});
test("A stopped summary cannot play late and short answers skip AI", async () => {
  const spoken: string[] = [];
  let finish!: (value: string) => void;
  const reader = new Reader(
    {
      summarize: () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
      speak: async (text) => {
        spoken.push(text);
      },
      listen: async () => "",
      available: () => true,
      reply: async () => "",
    },
    () => {},
  );
  reader.play(message("a", "Dlouhá odpověď. ".repeat(15)), true);
  assert.equal(reader.state.preparing, true);
  reader.stop();
  finish("Pozdní odpověď");
  reader.play(message("b", "Ahoj!"), true);
  await flush();
  assert.deepEqual(spoken, ["Ahoj!"]);
});

test("Stopping a conversation discards a late AI answer", async () => {
  let complete!: (answer: string) => void;
  const spoken: string[] = [];
  const reader = new Reader(
    {
      listen: async () => "Dotaz",
      available: () => true,
      reply: () =>
        new Promise((resolve) => {
          complete = resolve;
        }),
      speak: async (text) => {
        spoken.push(text);
      },
    },
    () => {},
  );
  reader.start();
  await flush();
  assert.ok(reader.state.preparing);
  reader.stop();
  complete("Pozdní odpověď");
  await flush();
  assert.deepEqual(spoken, []);
  assert.ok(!reader.state.conversation);
});

test("Only a current explicit command hands off one synthesized task and ends listening", async () => {
  for (const question of [
    "Jak by to fungovalo?",
    "Zatím nic nedělej.",
    "Když řeknu implementuj to",
    "Tak to rovnou implementuj.",
  ]) {
    let n = 0;
    const tasks: string[] = [];
    const reader = new Reader(
      {
        listen: async () => (++n === 1 ? question : ""),
        available: () => true,
        reply: async () => ({ prompt: "Přidej lupu." }),
        speak: async () => {},
      },
      () => {},
    );
    reader.start(async (prompt) => {
      tasks.push(prompt);
      return "queue";
    });
    await flush();
    const explicit = question.startsWith("Tak");
    assert.deepEqual(tasks, explicit ? ["Přidej lupu."] : []);
    assert.equal(n, explicit ? 1 : 2);
  }
});

test("Server speech renders one clip ahead and never plays buffered audio after stop", async () => {
  const rendered: string[] = [],
    played: string[] = [];
  let end!: () => void;
  const reader = new Reader(
    {
      available: () => true,
      listen: async () => "",
      reply: async () => "",
      serverVoice: () => true,
      synthesize: async (text) => {
        rendered.push(text);
        return "audio:" + text;
      },
      speak: async (text, _, _signal, audio) => {
        assert.equal(audio, "audio:" + text);
        played.push(text);
        await new Promise<void>((resolve) => {
          end = resolve;
        });
      },
    },
    () => {},
  );
  reader.play(message("a", "Slovo ".repeat(80)));
  await flush();
  assert.equal(rendered.length, 2);
  assert.deepEqual(played, [rendered[0]]);
  end();
  await flush();
  assert.equal(rendered.length, 3);
  assert.deepEqual(played, rendered.slice(0, 2));
  reader.stop();
  end();
  await flush();
  assert.equal(played.length, 2);
});

test("Voice model selection ignores hidden models and uses the lowest supported effort", async () => {
  const { voiceChoice } =
    await import("../src/modules/VoiceModule/server/voice-model");
  const model = (name: string, ...levels: string[]) => ({
    model: name,
    supportedReasoningEfforts: levels.map((reasoningEffort) => ({
      reasoningEffort,
    })),
  });
  assert.deepEqual(
    voiceChoice([
      { ...model("hidden", "low"), hidden: true },
      model("other", "high", "low", "minimal"),
    ]),
    { model: "other", effort: "minimal" },
  );
  assert.deepEqual(voiceChoice([]), { model: undefined, effort: "low" });
  assert.deepEqual(
    voiceChoice([model("other", "low"), model("gpt-6-sol", "high", "low")]),
    { model: "gpt-6-sol", effort: "low" },
  );
});
