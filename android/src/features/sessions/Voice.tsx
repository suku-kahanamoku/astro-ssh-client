import { useEffect, useRef, useState } from "react";
import { AppState, Modal, ScrollView, View } from "react-native";
import { useIsFocused } from "@react-navigation/native";
import * as Speech from "expo-speech";
import { ExpoSpeechRecognitionModule as mic } from "expo-speech-recognition";
import { createAudioPlayer } from "expo-audio";
import * as storage from "expo-secure-store";
import {
  Reader,
  type Handoff,
  discussionContext,
  settings,
  type State,
  type Options,
} from "../../../../shared/business/speech";
import type { Detail } from "../../core/contracts";
import { useClient } from "../../core/connection";
import { Action, Copy, Notice, Surface, styles } from "../../ui/components";

async function listen(
  signal: AbortSignal,
  preview: (text: string, finish: () => void) => void,
) {
  if (!(await mic.requestPermissionsAsync()).granted)
    throw Error("Povol přístup k mikrofonu.");
  if (signal.aborted) return "";
  return new Promise<string>((resolve, reject) => {
    let value = "";
    let timer: ReturnType<typeof setTimeout>;
    let sending = false;
    const send = () => {
      sending = true;
      mic.stop();
    };
    preview("", send);
    function finish(error = false) {
      clearTimeout(timer);
      subscriptions.forEach((s) => s.remove());
      signal.removeEventListener("abort", cancel);
      if (error) reject(Error("Rozpoznávání řeči selhalo."));
      else resolve(value);
    }
    const cancel = () => {
      finish();
      mic.abort();
    };
    const subscriptions = [
      mic.addListener("result", (e) => {
        value = e.results[0]?.transcript.trim() || "";
        preview(value, send);
      }),
      mic.addListener("end", () => {
        if (value || sending) finish();
        else timer = setTimeout(start, 500);
      }),
      mic.addListener("error", (e) => {
        if (e.error !== "no-speech") finish(true);
      }),
    ];
    signal.addEventListener("abort", cancel, { once: true });
    function start() {
      try {
        mic.start({ lang: "cs-CZ", continuous: false, interimResults: true });
      } catch {
        finish(true);
      }
    }
    start();
  });
}
async function speak(
  client: ReturnType<typeof useClient>,
  input: string,
  { voice, rate }: Options,
  signal: AbortSignal,
  prepared?: string,
) {
  const source =
    prepared ??
    (voice === "ai" ? (await client.speech(input, rate, signal)).audio : null);
  if (signal.aborted) return;
  return new Promise<void>((resolve, reject) => {
    const player = source ? createAudioPlayer(source) : null;
    let ended = false;
    function finish(error = false) {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      signal.removeEventListener("abort", cancel);
      player?.remove();
      if (error) reject(Error("Čtení selhalo. Zkontroluj český hlas."));
      else resolve();
    }
    const cancel = () => {
      if (!player) void Speech.stop();
      finish();
    };
    const timer = setTimeout(() => {
      if (!player) void Speech.stop();
      finish(true);
    }, 120000);
    signal.addEventListener("abort", cancel, { once: true });
    if (player) {
      player.addListener("playbackStatusUpdate", (s) => {
        if (s.didJustFinish) finish();
        else if (s.playbackState === "error") finish(true);
      });
      player.play();
    } else
      Speech.speak(input, {
        voice: voice || undefined,
        language: "cs-CZ",
        rate,
        onDone: () => finish(),
        onStopped: () => finish(),
        onError: () => finish(true),
      });
  });
}
const key = "workspace-speech";
export function useReader(data: Detail | undefined, handoff: Handoff) {
  const client = useClient();
  const latest = useRef(handoff);
  latest.current = handoff;
  const focused = useIsFocused();
  const current = useRef(data);
  current.current = focused ? data : undefined;
  const [state, change] = useState<State>({});
  const [reader] = useState(
    () =>
      new Reader(
        {
          summarize: client.summarize,
          synthesize: async (input, speed, signal) =>
            (await client.speech(input, speed, signal)).audio,
          speak: (text, options, signal, audio) =>
            speak(client, text, options, signal, audio),
          listen,
          available: () =>
            !!current.current && AppState.currentState === "active",
          context: () => discussionContext(current.current),
          reply: client.discuss,
        },
        change,
      ),
  );
  useEffect(() => {
    let alive = true;
    void storage
      .getItemAsync(key)
      .then((raw) => {
        if (alive) {
          reader.options = settings(raw);
          change({ ...reader.state });
        }
      })
      .catch(() => {});
    const subscription = AppState.addEventListener("change", (s) => {
      if (s !== "active") reader.stop();
    });
    return () => {
      alive = false;
      subscription.remove();
      reader.stop();
    };
  }, [reader]);
  useEffect(() => {
    if (!focused) reader.stop();
    else if (data && AppState.currentState === "active") reader.observe(data);
  }, [data, focused, reader]);
  return {
    reader,
    state,
    start: () => reader.start((prompt) => latest.current(prompt)),
  };
}
export function VoicePanel({
  reader,
  state,
  start,
}: {
  reader: Reader;
  state: State;
  start: () => void;
}) {
  const client = useClient();
  const [open, show] = useState(false);
  const [voices, setVoices] = useState<Speech.Voice[]>([]);
  const [ai, setAI] = useState(false);
  useEffect(() => {
    void Speech.getAvailableVoicesAsync()
      .then((list) =>
        setVoices(list.filter((v) => /^cs(-|$)/i.test(v.language))),
      )
      .catch(() => {});
    void client
      .speechEnabled()
      .then((x) => setAI(x.enabled))
      .catch(() => {});
  }, [client]);
  const opts = reader.options;
  function set(value: Partial<Options>) {
    reader.stop();
    reader.options = { ...opts, ...value };
    void storage
      .setItemAsync(key, JSON.stringify(reader.options))
      .catch(() => {});
  }
  return (
    <>
      <View style={styles.row}>
        <Action secondary label="Hlas" onPress={() => show(true)} />
        {!state.conversation && (
          <Action secondary label="🎧 Rozhovor" onPress={start} />
        )}
        {state.listening && (
          <>
            <Copy>Poslouchám…</Copy>
            <Action label="Domluveno" onPress={() => state.finish?.()} />
          </>
        )}
        {(state.playing || state.conversation) && (
          <Action
            label={state.conversation ? "Ukončit rozhovor" : "Zastavit čtení"}
            onPress={() => reader.stop()}
          />
        )}
      </View>
      {state.preparing && <Copy>Připravuji krátkou odpověď…</Copy>}
      {state.error && <Notice error>{state.error}</Notice>}
      <Modal
        visible={open}
        onRequestClose={() => show(false)}
        animationType="slide"
      >
        <Surface style={{ flex: 1, paddingTop: 40 }}>
          <ScrollView contentContainerStyle={styles.content}>
            <Action secondary label="Zavřít" onPress={() => show(false)} />
            <Copy>Čtení odpovědí</Copy>
            {(["off", "final", "live", "smart"] as const).map((mode, i) => (
              <Action
                key={mode}
                secondary={opts.mode !== mode}
                label={
                  [
                    "Pouze ručně",
                    "Po dokončení",
                    "Průběžně včetně komentářů",
                    "Stručně po dokončení",
                  ][i]!
                }
                onPress={() => set({ mode })}
              />
            ))}
            <Action
              label={
                opts.fullConversation
                  ? "Rozhovor · celé odpovědi"
                  : "Rozhovor · stručné odpovědi"
              }
              onPress={() => set({ fullConversation: !opts.fullConversation })}
            />
            <Copy>Delší odpovědi ve stručném režimu převypráví Codex.</Copy>
            <Copy>Rychlost</Copy>
            <View style={styles.row}>
              {[0.8, 1, 1.2, 1.5].map((rate) => (
                <Action
                  key={rate}
                  label={rate + "×"}
                  secondary={opts.rate !== rate}
                  onPress={() => set({ rate })}
                />
              ))}
            </View>
            <Copy>Český hlas · systém může zpracovat řeč online.</Copy>
            <Action
              secondary={!!opts.voice}
              label="Systémový"
              onPress={() => set({ voice: "" })}
            />
            {ai && (
              <Action
                secondary={opts.voice !== "ai"}
                label="Jirka · AI na serveru"
                onPress={() => set({ voice: "ai" })}
              />
            )}
            {voices.map((v) => (
              <Action
                key={v.identifier}
                label={v.name}
                secondary={opts.voice !== v.identifier}
                onPress={() => set({ voice: v.identifier })}
              />
            ))}
            <Copy>
              Rozhovor používá rozpoznání řeči v telefonu a kontext relace.
              Odpovědi uslyšíš jen hlasem. Příkaz „Implementuj to“ předá zadání
              agentovi.
            </Copy>
          </ScrollView>
        </Surface>
      </Modal>
    </>
  );
}
