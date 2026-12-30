import { node } from "../CoreModule/client/api";

type VoiceField = HTMLInputElement | HTMLTextAreaElement;
type SpeechResult = ArrayLike<{ transcript: string }> & { isFinal: boolean };
interface BrowserRecognition extends EventTarget {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  stop(): void;
  abort(): void;
}
export type BrowserRecognitionConstructor = new () => BrowserRecognition;

let active: { field: VoiceField; cancel: () => void } | undefined;

export function cancelVoiceInput(container?: HTMLElement) {
  if (active && (!container || container.contains(active.field)))
    active.cancel();
}

export function dictationInsertion(
  value: string,
  start: number,
  end: number,
  transcript: string,
  maxLength: number,
) {
  const spoken = transcript.trim();
  if (!spoken) return "";
  const left = value.slice(0, start);
  const right = value.slice(end);
  const spaceBefore =
    left && !/\s$/.test(left) && !/^[,.;:!?)]/.test(spoken) ? " " : "";
  const spaceAfter = right && !/^[\s,.;:!?)]/.test(right) ? " " : "";
  const insertion = spaceBefore + spoken + spaceAfter;
  if (maxLength < 0) return insertion;
  const room = maxLength - left.length - right.length;
  if (room <= spaceBefore.length) return "";
  return insertion.slice(0, room);
}

export function mountVoiceInput(field: VoiceField) {
  const browser = window as Window & {
    SpeechRecognition?: BrowserRecognitionConstructor;
    webkitSpeechRecognition?: BrowserRecognitionConstructor;
  };
  const Recognition =
    browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  const group = node("div", undefined, "workspace-voice-field");
  const button = node("button", undefined, "btn btn-sm btn-square btn-ghost");
  const status = node("p", undefined, "workspace-voice-status");
  status.setAttribute("role", "status");
  status.hidden = true;
  button.type = "button";
  if (field.id) button.setAttribute("aria-controls", field.id);
  const microphone =
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5.5 10.5v1a6.5 6.5 0 0 0 13 0v-1M12 18v3.5m-3 0h6"/></svg>';
  const pause =
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="4" width="5" height="16" rx="1"/><rect x="14" y="4" width="5" height="16" rx="1"/></svg>';
  field.before(group);
  group.append(field, button, status);

  function announce(message: string) {
    status.textContent = message;
    status.hidden = !message;
  }
  function showRecording(recording: boolean) {
    button.setAttribute("aria-pressed", String(recording));
    button.innerHTML = recording ? pause : microphone;
    button.classList.toggle("btn-ghost", !recording);
    const label = recording ? "Pozastavit diktování" : "Diktovat česky";
    button.title = label;
    button.setAttribute("aria-label", label);
    button.classList.toggle("btn-error", recording);
  }
  function sync() {
    button.disabled = field.disabled || field.readOnly;
    if (button.disabled) cancelVoiceInput(field);
  }
  showRecording(false);
  sync();

  let recognition: BrowserRecognition | undefined;
  button.addEventListener("click", () => {
    if (button.disabled) return;
    if (recognition) {
      announce("Dokončuji přepis…");
      try {
        recognition.stop();
      } catch {
        cancelVoiceInput(field);
      }
      return;
    }
    if (!Recognition || !window.isSecureContext) {
      announce("V tomto prohlížeči není hlasové diktování dostupné.");
      return;
    }
    cancelVoiceInput();
    const listener = new Recognition();
    recognition = listener;
    listener.lang = "cs-CZ";
    listener.continuous = true;
    listener.interimResults = true;
    let committed = 0;
    let preview: { start: number; end: number; original: string } | undefined;
    // Keep the visible draft if the user takes over typing.
    const manualEdit = () => cancelVoiceInput(field);
    field.addEventListener("beforeinput", manualEdit);
    function finish(message = "") {
      if (recognition !== listener) return;
      field.removeEventListener("beforeinput", manualEdit);
      recognition = undefined;
      if (active?.field === field) active = undefined;
      showRecording(false);
      announce(message);
    }
    active = {
      field,
      cancel() {
        finish();
        listener.abort();
      },
    };
    listener.addEventListener("start", () => {
      if (recognition === listener) announce("Poslouchám…");
    });
    listener.addEventListener("result", (event) => {
      if (recognition !== listener || field.disabled || !field.isConnected)
        return;
      const { results } = event as Event & {
        results: ArrayLike<SpeechResult>;
      };
      // The browser can revise or remove the entire non-final suffix.
      const start =
        preview?.start ?? field.selectionStart ?? field.value.length;
      const end = preview?.end ?? field.selectionEnd ?? start;
      const original = preview?.original ?? field.value.slice(start, end);
      const base =
        field.value.slice(0, start) + original + field.value.slice(end);
      let confirmed = "";
      let pending = "";
      for (let index = committed; index < results.length; index++) {
        const result = results[index];
        const text = result[0]?.transcript.trim() ?? "";
        if (result.isFinal) {
          committed = index + 1;
          confirmed += " " + text;
        } else {
          pending += " " + text;
        }
      }
      const fixed = dictationInsertion(
        base,
        start,
        start + original.length,
        confirmed,
        field.maxLength,
      );
      const offset = start + fixed.length;
      const remaining = fixed ? "" : original;
      const draft = dictationInsertion(
        base.slice(0, start) +
          fixed +
          base.slice(start + (fixed ? original.length : 0)),
        offset,
        offset + remaining.length,
        pending,
        field.maxLength,
      );
      preview = draft
        ? { start: offset, end: offset + draft.length, original: remaining }
        : undefined;
      const insertion = fixed + draft || original;
      if (field.value.slice(start, end) === insertion) return;
      field.setRangeText(insertion, start, end, "end");
      if (field.selectionEnd === field.value.length)
        field.scrollTop = field.scrollHeight;
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    listener.addEventListener("end", () => finish());
    listener.addEventListener("error", (event) => {
      const { error } = event as Event & { error: string };
      const messages: Record<string, string> = {
        "not-allowed": "Povol této stránce přístup k mikrofonu.",
        "service-not-allowed": "Prohlížeč nepovolil službu rozpoznávání řeči.",
        "audio-capture": "Mikrofon je nedostupný.",
        "no-speech":
          "Nebyla rozpoznána žádná řeč. Zkus diktování spustit znovu.",
        network: "Služba rozpoznávání řeči je nedostupná.",
        "language-not-supported":
          "Tento prohlížeč nepodporuje rozpoznávání češtiny.",
      };
      finish(
        error === "aborted"
          ? ""
          : (messages[error] ?? "Diktování se nepodařilo."),
      );
    });
    showRecording(true);
    announce("Spouštím mikrofon…");
    try {
      listener.start();
    } catch {
      finish("Mikrofon se nepodařilo spustit.");
    }
  });

  return sync;
}
