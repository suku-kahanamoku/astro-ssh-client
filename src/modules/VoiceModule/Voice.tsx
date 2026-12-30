import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Volume2, Square, Play, AudioLines } from "lucide-react";
import {
  Reader,
  type Handoff,
  type VoiceReply,
  discussionContext,
  settings,
  type Options,
  type State,
} from "../../../shared/business/speech";
import type { ChatMessage, Detail } from "../../../shared/workspace";
import { api } from "../CoreModule/client/api";
import { cancelVoiceInput } from "./voice-input";
import { capture } from "./capture";
import { Headphones } from "lucide-react";

// Resume during the user gesture, before the asynchronous synthesis request.
let context: AudioContext | undefined;
function unlock() {
  try {
    if (!context || context.state === "closed") context = new AudioContext();
    void context.resume().catch(() => {});
  } catch {}
}
async function playWave(url: string, signal: AbortSignal) {
  const ctx = context;
  if (!ctx || ctx.state !== "running")
    throw Error(
      "Prohlížeč blokuje zvuk. Povol přehrávání zvuku pro tento web.",
    );
  const bytes = Uint8Array.from(atob(url.split(",")[1]), (c) =>
    c.charCodeAt(0),
  );
  const buffer = await ctx.decodeAudioData(bytes.buffer);
  if (signal.aborted) return;
  await new Promise<void>((resolve) => {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    const cancel = () => source.stop();
    signal.addEventListener("abort", cancel, { once: true });
    source.onended = () => {
      signal.removeEventListener("abort", cancel);
      source.disconnect();
      resolve();
    };
    source.start();
  });
}
async function speak(
  input: string,
  options: Options,
  signal: AbortSignal,
  prepared?: string,
  continuous = false,
) {
  cancelVoiceInput();
  if (!prepared && options.voice !== "ai") {
    try {
      return await playSystem(input, options, signal);
    } catch {
      if (signal.aborted) return;
    }
  }
  // Reuse the running audio graph across clips to avoid opening a new media
  // pipeline between words. Keep the media element fallback for mobile.
  if (continuous && prepared && context?.state === "running") {
    try {
      return await playWave(prepared, signal);
    } catch {
      if (signal.aborted) return;
    }
  }
  // The local model accepts at most 140 characters per request.
  for (let rest = input; rest && !signal.aborted;) {
    const split = rest.length > 140 ? rest.lastIndexOf(" ", 140) : rest.length;
    const n = split > 0 ? split : 140;
    const { audio: url } = prepared
      ? { audio: prepared }
      : await api<{ audio: string }>(
          "speech",
          { input: rest.slice(0, n), speed: options.rate },
          signal,
        );
    rest = rest.slice(n).trimStart();
    if (signal.aborted) return;
    try {
      await new Promise<void>((resolve, reject) => {
        const audio = new Audio(url);
        const cancel = () => {
          audio.pause();
          finish();
        };
        function finish(error = false) {
          signal.removeEventListener("abort", cancel);
          audio.onended = audio.onerror = null;
          if (error) reject(Error("Zvuk nelze přehrát."));
          else resolve();
        }
        signal.addEventListener("abort", cancel, { once: true });
        audio.onended = () => finish();
        audio.onerror = () => finish(true);
        void audio.play().catch(() => finish(true));
      });
    } catch {
      if (!signal.aborted) await playWave(url, signal);
    }
  }
}
function playSystem(
  input: string,
  { voice, rate }: Options,
  signal: AbortSignal,
) {
  return new Promise<void>((resolve, reject) => {
    const engine = window.speechSynthesis;
    const cancel = () => {
      engine.cancel();
      finish();
    };
    const finish = (error = false) => {
      signal.removeEventListener("abort", cancel);
      if (error) reject(Error("Systémový hlas selhal."));
      else resolve();
    };
    const selected = engine
      ?.getVoices()
      .find(
        (v) =>
          v.localService &&
          /^cs(-|$)/i.test(v.lang) &&
          (!voice || v.voiceURI === voice),
      );
    if (!selected)
      return reject(
        Error(
          "Český místní hlas není dostupný. Nainstaluj jej v systému nebo změň hlas.",
        ),
      );
    const utterance = new SpeechSynthesisUtterance(input);
    utterance.voice = selected;
    utterance.lang = "cs-CZ";
    utterance.rate = rate;
    utterance.onend = () => finish();
    utterance.onerror = () => finish(true);
    signal.addEventListener("abort", cancel, { once: true });
    engine.speak(utterance);
  });
}
const Context = createContext<{ reader: Reader; state: State } | null>(null);
const key = "workspace-speech";
export function VoiceProvider({
  data,
  children,
}: {
  data?: Detail;
  children: ReactNode;
}) {
  const [state, change] = useState<State>({});
  const current = useRef(data);
  current.current = data;
  const [reader] = useState(
    () =>
      new Reader(
        {
          summarize: async (input, signal) =>
            (await api<{ text: string }>("speech-summary", { input }, signal))
              .text,
          speak,
          serverVoice: ({ voice }) =>
            !window.speechSynthesis
              ?.getVoices()
              .some(
                (v) =>
                  v.localService &&
                  /^cs(-|$)/i.test(v.lang) &&
                  (!voice || v.voiceURI === voice),
              ),
          synthesize: async (input, speed, signal) =>
            (await api<{ audio: string }>("speech", { input, speed }, signal))
              .audio,
          listen: (signal, preview) => capture(context, signal, preview),
          available: () => !!current.current && !document.hidden,
          context: () => discussionContext(current.current),
          reply: async (payload, signal) =>
            (await api<{ answer: VoiceReply }>("discuss", payload, signal))
              .answer,
        },
        change,
      ),
  );
  useEffect(() => {
    try {
      reader.options = settings(localStorage.getItem(key));
      change({});
    } catch {}
    const stop = () => reader.stop();
    const background = () => {
      if (document.hidden) stop();
    };
    const interrupt = (e: Event) => {
      if (
        e.target instanceof Element &&
        (e.target.closest(".workspace-voice-field button") ||
          (e.type === "beforeinput" && reader.state.conversation))
      )
        stop();
    };
    document.addEventListener("click", interrupt, true);
    document.addEventListener("beforeinput", interrupt);
    document.addEventListener("visibilitychange", background);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("click", interrupt, true);
      document.removeEventListener("beforeinput", interrupt);
      document.removeEventListener("visibilitychange", background);
      window.removeEventListener("pagehide", stop);
      stop();
    };
  }, [reader]);
  useEffect(() => {
    if (data && !document.hidden) reader.observe(data);
  }, [reader, data]);
  return (
    <Context.Provider value={{ reader, state }}>{children}</Context.Provider>
  );
}
export function TalkButton({ handoff }: { handoff: Handoff }) {
  const latest = useRef(handoff);
  latest.current = handoff;
  const ctx = useContext(Context);
  if (!ctx) return null;
  const { reader, state } = ctx;
  const title = state.conversation ? "Zastavit pomocníka" : "Spustit rozhovor";
  return (
    <button
      type="button"
      className="btn btn-circle talk-button"
      title={title}
      aria-label={title}
      aria-pressed={!!state.conversation}
      onClick={() => {
        if (state.conversation) return reader.stop();
        unlock();
        cancelVoiceInput();
        reader.start((prompt) => latest.current(prompt));
      }}
    >
      {state.conversation ? <Square size={16} /> : <Headphones size={19} />}
    </button>
  );
}
export function ReadButton({ message }: { message: ChatMessage }) {
  const ctx = useContext(Context);
  if (!ctx) return null;
  const { reader, state } = ctx;
  const playing = state.playing === message.info.id;
  return (
    <>
      <button
        type="button"
        title={playing ? "Zastavit čtení" : "Přehrát"}
        onClick={() => {
          unlock();
          playing ? reader.stop() : reader.play(message);
        }}
      >
        {playing ? <Square size={16} /> : <Volume2 size={17} />}
        <span className="sr-only">
          {playing ? "Zastavit čtení" : "Přehrát"}
        </span>
      </button>
      {!playing && (
        <button
          type="button"
          title="Přehrát stručně"
          onClick={() => {
            unlock();
            reader.play(message, true);
          }}
        >
          <AudioLines size={17} />
          <span className="sr-only">Přehrát stručně</span>
        </button>
      )}
    </>
  );
}
type VoiceDialog = { dialog: React.RefObject<HTMLDialogElement | null> };
export function VoiceActions({
  latest,
  dialog,
  close,
}: VoiceDialog & { latest?: ChatMessage; close: () => void }) {
  const { reader, state } = useContext(Context)!;
  return (
    <>
      <button
        className="btn btn-ghost btn-sm"
        type="button"
        onClick={() => {
          close();
          unlock();
          dialog.current?.showModal();
        }}
      >
        <Volume2 size={17} />
        Hlas
      </button>
      {latest && !state.playing && !state.conversation && (
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={() => {
            close();
            unlock();
            reader.play(latest);
          }}
        >
          <Play size={17} aria-hidden />
          Přehrát poslední odpověď
        </button>
      )}
    </>
  );
}
export function VoiceControls({ dialog }: VoiceDialog) {
  const { reader, state } = useContext(Context)!;
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [ai, setAI] = useState(false);
  const options = reader.options;
  function set(patch: Partial<Options>) {
    reader.stop();
    reader.options = { ...options, ...patch };
    try {
      localStorage.setItem(key, JSON.stringify(reader.options));
    } catch {}
  }
  useEffect(() => {
    const engine = window.speechSynthesis;
    const load = () =>
      setVoices(
        engine
          ?.getVoices()
          .filter((v) => v.localService && /^cs(-|$)/i.test(v.lang)) || [],
      );
    load();
    engine?.addEventListener("voiceschanged", load);
    void api<{ enabled: boolean }>("speech")
      .then((x) => setAI(x.enabled))
      .catch(() => {});
    return () => engine?.removeEventListener("voiceschanged", load);
  }, []);
  return (
    <>
      <div className="session-voice-status">
        {(state.conversation || state.playing) && (
          <div
            className="voice-signal"
            data-phase={
              state.listening
                ? "listen"
                : state.speaking || (state.playing && !state.preparing)
                  ? "speak"
                  : "think"
            }
          >
            <div aria-hidden="true">
              {Array.from({ length: 9 }, (_, i) => (
                <i key={i} style={{ animationDelay: -i * 0.17 + "s" }} />
              ))}
            </div>
            <span role="status" className="truncate">
              {state.listening
                ? "Poslouchám…"
                : state.speaking || (state.playing && !state.preparing)
                  ? "Odpovídám…"
                  : "Přemýšlím…"}
            </span>
          </div>
        )}
        {state.finish && (
          <>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={state.finish}
            >
              Domluveno
            </button>
          </>
        )}
        {(state.playing || state.conversation) && (
          <button
            type="button"
            className="btn btn-error btn-sm"
            onClick={() => reader.stop()}
          >
            <Square size={13} />
            {state.conversation ? "Ukončit rozhovor" : "Zastavit čtení"}
          </button>
        )}
        {state.error && (
          <span role="alert" className="text-sm">
            {state.error}
          </span>
        )}
      </div>
      <dialog ref={dialog} className="modal">
        <div className="modal-box grid gap-4">
          <h2 className="text-lg font-bold">Hlasové odpovědi</h2>
          <label>
            Čtení odpovědí
            <select
              className="select w-full"
              value={options.mode}
              onChange={(e) => set({ mode: e.target.value as Options["mode"] })}
            >
              <option value="off">Pouze ručně</option>
              <option value="smart">Stručně po dokončení</option>
              <option value="final">Po dokončení</option>
              <option value="live">Průběžně včetně komentářů</option>
            </select>
          </label>
          <label className="flex items-center gap-2">
            <input
              className="checkbox"
              type="checkbox"
              checked={!options.fullConversation}
              onChange={(e) => set({ fullConversation: !e.target.checked })}
            />
            V rozhovoru odpovídat stručně
          </label>
          <p className="text-sm">
            Delší odpovědi převypráví Codex. Původní text zůstane v chatu.
          </p>
          <label>
            Český hlas
            <select
              className="select w-full"
              value={options.voice}
              onChange={(e) => set({ voice: e.target.value })}
            >
              <option value="">Automaticky · místní</option>
              {voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name}
                </option>
              ))}
              {ai && <option value="ai">Jirka · AI na serveru</option>}
            </select>
          </label>
          {!voices.length && !ai && (
            <p role="status">
              Zařízení nenabízí místní český hlas. Zkontroluj hlasy v nastavení
              systému.
            </p>
          )}
          {!voices.length && ai && options.voice !== "ai" && (
            <p role="status">
              Zařízení nenabízí místní český hlas. Použije se hlas Jirka.
            </p>
          )}
          <label>
            Rychlost
            <select
              className="select w-full"
              value={options.rate}
              onChange={(e) => set({ rate: Number(e.target.value) })}
            >
              {[0.8, 1, 1.2, 1.5].map((r) => (
                <option key={r} value={r}>
                  {r}×
                </option>
              ))}
            </select>
          </label>
          <p className="text-sm">
            Sluchátka u promptu spustí samostatný rozhovor. Po pauze se zvuk
            přepíše na serveru. Pomocník zná poslední zprávy relace a odpovídá
            hlasem. Výslovný příkaz jako „Implementuj to“ předá agentovi jako
            zadání a rozhovor ukončí.
          </p>
          <div className="modal-action flex-wrap">
            <button
              className="btn"
              type="button"
              onClick={() => dialog.current?.close()}
            >
              Zavřít
            </button>
          </div>
        </div>
      </dialog>
    </>
  );
}
