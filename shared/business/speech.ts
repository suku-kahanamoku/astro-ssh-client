import type { ChatMessage, Detail } from "../workspace";

export type Options = {
  mode: "off" | "final" | "live" | "smart";
  fullConversation?: boolean;
  voice: string;
  rate: number;
};
export const defaults: Options = { mode: "off", voice: "", rate: 1 };
export function settings(raw: string | null): Options {
  try {
    const value = JSON.parse(raw || "{}");
    return {
      mode:
        value.mode === "smart" ||
        value.mode === "final" ||
        value.mode === "live"
          ? value.mode
          : "off",
      fullConversation: value.fullConversation === true,
      rate: [0.8, 1, 1.2, 1.5].includes(value.rate) ? value.rate : 1,
      voice: typeof value.voice === "string" ? value.voice : "",
    };
  } catch {
    return defaults;
  }
}
export function narration(message: ChatMessage) {
  if (message.info.role !== "assistant" || message.info.error) return "";
  return plainText(message);
}
function plainText(message: ChatMessage) {
  return message.parts
    .filter((p) => p.type === "text" && typeof p.text === "string")
    .map((p) => String(p.text))
    .join("\n\n")
    .replace(/(\x60{3}|~~~)[\s\S]*?(?:\1|$)/g, " ")
    .replace(/\x60[^\x60\n]*(?:\x60|$)/gm, " ")
    .replace(/^(?: {4}|\t|\s*[$>]|\s*\|).*$/gm, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*(?:\)|$)/g, "$1")
    .replace(/https?:\/\/\S+/gi, " ")
    .replace(
      /(?:password|heslo|token|secret|api[_-]?key|bearer)\s*[:=]?\s*\S+|\bsk-[\w-]{8,}/gi,
      " skryto ",
    )
    .replace(/[*_#~|]|^\s*[-+] /gm, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type Discussion = {
  context: string;
  history: { question: string; answer: string }[];
  question: string;
  brief: boolean;
};
export function discussionContext(data?: Detail) {
  if (!data) return "";
  return JSON.stringify({
    title: data.session.title,
    messages: data.messages
      .slice(-10)
      .map((m) => ({ role: m.info.role, text: plainText(m).slice(-1800) })),
  }).slice(-22000);
}
export type VoiceReply = string | { prompt: string };
export type Handoff = (prompt: string) => Promise<"prompt" | "queue">;

// A model suggestion alone must never trigger a session action.
export function explicitCommand(text: string) {
  const normalized = text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .trim();
  if (
    /\?|\b(kdyby|kdyz|pokud|jestli|napriklad|nere[ks]|nechci|nedel[ae]j|neprovadej|neposilej|nespoustej|neimplementuj|zatim ne|jen navrh|jen prompt|jen brainstorming|co kdyby|jak by|rekni|vysvetli|navrhni)\b/.test(
      normalized,
    )
  )
    return false;
  return /\b(udelej|proved|provedte|vykonej|realizuj|zrealizuj|implementuj|naimplementuj|uprav|oprav|pridej|odeber|odstran|smaz|predelej|vytvor|vygeneruj|nasad|spust|otestuj|zmen|nastav|nainstaluj|zapni|vypni|zadej|predej|posli|odesli|aplikuj|zpracuj|zapracuj|pust se|dej to agentovi|at agent|chci abys|chci, abys)\b/.test(
    normalized,
  );
}
export type Device = {
  summarize?: (input: string, signal: AbortSignal) => Promise<string>;
  speak: (
    text: string,
    options: Options,
    signal: AbortSignal,
    audio?: string,
    continuous?: boolean,
  ) => Promise<void>;
  serverVoice?: (options: Options) => boolean;
  synthesize?: (
    text: string,
    rate: number,
    signal: AbortSignal,
  ) => Promise<string>;
  listen: (
    signal: AbortSignal,
    preview: (text: string, finish?: () => void) => void,
  ) => Promise<string>;
  reply: (payload: Discussion, signal: AbortSignal) => Promise<VoiceReply>;
  context?: () => string;
  available: () => boolean;
};
export type State = {
  playing?: string;
  preparing?: boolean;
  conversation?: boolean;
  listening?: boolean;
  speaking?: boolean;
  finish?: () => void;
  error?: string;
};
export class Reader {
  state: State = {};
  options = defaults;
  private controller = new AbortController();
  private queue: string[] = [];
  private busy = false;
  private preload?: () => void;
  private last?: string;
  private prefix = "";
  private finished = false;
  private muted = false;
  private initial = true;
  constructor(
    private device: Device,
    private change: (s: State) => void,
  ) {}
  private update(s: State) {
    this.state = s;
    this.change(s);
  }
  stop(error?: string) {
    this.controller.abort();
    this.controller = new AbortController();
    this.queue = [];
    this.preload = undefined;
    this.busy = false;
    this.muted = true;
    this.update({ error });
  }
  private async drain() {
    if (this.busy) return;
    const { signal } = this.controller;
    this.busy = true;
    try {
      while (this.queue.length && !signal.aborted)
        await this.playQueue(this.queue, signal);
      if (signal.aborted) return;
      if (this.finished) this.update({});
    } catch (e) {
      if (!signal.aborted)
        this.stop(e instanceof Error ? e.message : "Hlas není dostupný.");
    } finally {
      if (!signal.aborted) this.busy = false;
    }
  }
  start(handoff?: Handoff) {
    this.stop();
    void this.discuss(this.controller.signal, handoff);
  }
  private async discuss(signal: AbortSignal, handoff?: Handoff) {
    const history: Discussion["history"] = [];
    try {
      while (!signal.aborted && this.device.available()) {
        this.update({ conversation: true, listening: true });
        const question = (
          await this.device.listen(signal, (_, finish) => {
            if (!signal.aborted)
              this.update(
                finish
                  ? { conversation: true, listening: true, finish }
                  : { conversation: true, preparing: true },
              );
          })
        ).trim();
        if (signal.aborted) return;
        if (!question || !this.device.available()) break;
        this.update({ conversation: true, preparing: true });
        const reply = await this.device.reply(
          {
            context: this.device.context?.() || "",
            history: [...history],
            question,
            brief: !this.options.fullConversation,
          },
          signal,
        );
        if (signal.aborted) return;
        if (
          typeof reply !== "string" &&
          explicitCommand(question) &&
          reply.prompt.trim() &&
          handoff &&
          this.device.available()
        ) {
          const mode = await handoff(reply.prompt.trim());
          if (signal.aborted) return;
          this.update({ conversation: true, speaking: true });
          await this.device.speak(
            mode === "queue"
              ? "Zadání je ve frontě."
              : "Zadání jsem předal agentovi.",
            this.options,
            signal,
          );
          break;
        }
        const answer =
          typeof reply === "string"
            ? reply
            : "Chceš zadání předat agentovi? Řekni třeba „Implementuj to“.";
        history.push({ question, answer });
        if (history.length > 10) history.shift();
        this.update({ conversation: true, speaking: true });
        await this.playQueue([...this.chunks(answer)], signal);
      }
      if (!signal.aborted) this.stop();
    } catch (error) {
      if (!signal.aborted)
        this.stop(
          error instanceof Error
            ? error.message
            : "Hlasový rozhovor se nezdařil.",
        );
    }
  }
  private serverVoice() {
    return (
      this.options.voice === "ai" || !!this.device.serverVoice?.(this.options)
    );
  }
  private async playQueue(queue: string[], signal: AbortSignal) {
    const options = this.options;
    const continuous = queue.length > 1 || !this.finished;
    const render = this.serverVoice() ? this.device.synthesize : undefined;
    // Keep at most one future clip. Capture failures immediately even if the
    // current clip is still playing or the user has stopped playback.
    const prepare = (text: string) =>
      render?.(text, options.rate, signal).then(
        (audio) => ({ audio }),
        (error) => ({ error }),
      );
    let pending: ReturnType<typeof prepare>;
    const preload = () => {
      if (!pending && queue[0] && !signal.aborted) pending = prepare(queue[0]);
    };
    if (queue === this.queue) this.preload = preload;
    try {
      while (queue.length && !signal.aborted) {
        preload();
        const ready = pending ? await pending : undefined;
        if (signal.aborted) return;
        if (ready && "error" in ready) throw ready.error;
        const text = queue.shift()!;
        pending = undefined;
        const playing = this.device.speak(
          text,
          options,
          signal,
          ready?.audio,
          continuous,
        );
        preload();
        await playing;
      }
    } finally {
      if (this.preload === preload) this.preload = undefined;
    }
  }
  private *chunks(text: string) {
    const server = this.serverVoice();
    let limit = server ? (this.device.synthesize ? 60 : 140) : 500;
    while (text.length > limit) {
      const boundary = text.slice(0, limit + 1).match(/^.{25,}[.!?;,:]\s/u);
      const split = boundary
        ? boundary[0].length - 1
        : text.lastIndexOf(" ", limit);
      const n = split > 0 ? split : limit;
      yield text.slice(0, n);
      text = text.slice(n).trimStart();
      if (server) limit = 140;
    }
    if (text) yield text;
  }
  private enqueue(text: string) {
    this.queue.push(...this.chunks(text));
    this.preload?.();
    void this.drain();
  }
  private async brief(text: string) {
    if (text.length <= 110 || !this.device.summarize) return this.enqueue(text);
    const { signal } = this.controller;
    this.update({ ...this.state, preparing: true });
    try {
      const answer = await this.device.summarize(text, signal);
      if (signal.aborted) return;
      this.update({ ...this.state, preparing: false });
      this.enqueue(answer);
    } catch {
      if (!signal.aborted)
        this.stop(
          "Shrnutí se nepodařilo připravit. Celou odpověď si můžeš přehrát tlačítkem Přehrát.",
        );
    }
  }
  play(message: ChatMessage, brief = false) {
    this.stop();
    this.finished = true;
    const text = narration(message);
    if (!text) return this.stop("Zpráva neobsahuje text ke čtení.");
    this.update({ playing: message.info.id });
    if (brief) return void this.brief(text);
    this.enqueue(text);
  }
  observe(data: Detail) {
    const msg = data.messages.at(-1);
    const id = msg?.info.role === "assistant" ? msg.info.id : undefined;
    if (this.initial) {
      this.initial = false;
      this.last = id;
      this.muted = true;
      return;
    }
    if (!id || !msg) return;
    if (this.state.conversation) {
      this.last = id;
      this.muted = true;
      return;
    }
    if (id !== this.last) {
      this.stop();
      this.last = id;
      this.prefix = "";
      this.finished = false;
      this.muted = this.options.mode === "off";
    }
    if (this.muted || this.finished) return;
    if (msg.info.error) return this.stop("Odpověď skončila chybou.");
    const done = data.status.type === "idle";
    const brief = this.options.mode === "smart";
    if (brief) {
      if (!done) return;
      this.finished = true;
      this.update({ ...this.state, playing: id });
      void this.brief(narration(msg));
      return;
    }
    if (!done && this.options.mode !== "live") return;
    let text = narration(msg);
    if (!done) {
      let end = 0;
      for (const match of text.matchAll(/[.!?](?=\s)/g)) end = match.index + 1;
      if (!end) return;
      text = text.slice(0, end);
    }
    // Final snapshots can replace progress commentary with a different answer.
    if (!text.startsWith(this.prefix) && !done) return;
    const next = text.startsWith(this.prefix)
      ? text.slice(this.prefix.length).trim()
      : text;
    this.prefix = text;
    this.finished = done;
    if (next) this.update({ ...this.state, playing: id });
    if (next || done) this.enqueue(next);
  }
}
