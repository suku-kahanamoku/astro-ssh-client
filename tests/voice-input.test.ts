import assert from "node:assert/strict";
import test from "node:test";
import {
  cancelVoiceInput,
  dictationInsertion,
  mountVoiceInput,
} from "../src/modules/WorkspaceModule/client/voice-input";

test("Dictation inserts text at the cursor with spacing and honors the field limit", () => {
  assert.equal(dictationInsertion("A B", 1, 1, " hlasem ", 10), " hlasem");
  assert.equal(dictationInsertion("A konec", 2, 2, " hlasem ", -1), "hlasem ");
  assert.equal(dictationInsertion("A B", 2, 3, "slovo", 5), "slo");
  assert.equal(dictationInsertion("A", 1, 1, "text", 2), "");
  assert.equal(dictationInsertion("A", 1, 1, " ", 10), "");
});

test("Live dictation replaces drafts, pauses and cancels when disabled", (t) => {
  class Control extends EventTarget {
    innerHTML = "";
    children: Control[] = [];
    attributes = new Map<string, string>();
    classList = { toggle() {} };
    disabled = false;
    isConnected = true;
    value = "Oprav";
    selectionStart = 5;
    selectionEnd = 5;
    maxLength = 100;
    wrapper?: Control;
    before(wrapper: Control) {
      this.wrapper = wrapper;
    }
    append(...children: Control[]) {
      this.children.push(...children);
    }
    setAttribute(name: string, value: string) {
      this.attributes.set(name, value);
    }
    contains(node: Control) {
      return node === this;
    }
    setRangeText(text: string, start: number, end: number) {
      this.value = this.value.slice(0, start) + text + this.value.slice(end);
      this.selectionStart = this.selectionEnd = start + text.length;
    }
  }

  let recognition: Recognition;
  class Recognition extends EventTarget {
    interimResults = false;
    lang = "";
    constructor() {
      super();
      recognition = this;
    }
    start() {
      this.dispatchEvent(new Event("start"));
    }
    stop() {
      this.dispatchEvent(new Event("end"));
    }
    abort() {
      this.dispatchEvent(new Event("end"));
    }
    result(transcript: string, isFinal: boolean, draft?: string) {
      this.dispatchEvent(
        Object.assign(new Event("result"), {
          resultIndex: 0,
          results: [
            Object.assign([{ transcript }], { isFinal }),
            ...(draft
              ? [Object.assign([{ transcript: draft }], { isFinal: false })]
              : []),
          ],
        }),
      );
    }
  }

  Object.defineProperties(globalThis, {
    document: {
      configurable: true,
      value: { createElement: () => new Control() },
    },
    window: {
      configurable: true,
      value: { webkitSpeechRecognition: Recognition, isSecureContext: true },
    },
  });
  t.after(() => {
    cancelVoiceInput();
    Reflect.deleteProperty(globalThis, "window");
    Reflect.deleteProperty(globalThis, "document");
  });

  const field = new Control();
  const sync = mountVoiceInput(field as unknown as HTMLTextAreaElement);
  const [, button, status] = field.wrapper!.children;
  let inputEvents = 0;
  field.addEventListener("input", () => inputEvents++);
  const microphone = button.innerHTML;
  button.dispatchEvent(new Event("click"));
  assert.notEqual(button.innerHTML, microphone);
  assert.equal(recognition!.interimResults, true);
  assert.equal(recognition!.lang, "cs-CZ");
  assert.equal(button.attributes.get("aria-pressed"), "true");
  recognition!.result("chyba", false);
  assert.equal(field.value, "Oprav chyba");
  recognition!.result("chybné", false);
  assert.equal(field.value, "Oprav chybné");
  recognition!.result("chybné", true, "tlač");
  assert.equal(field.value, "Oprav chybné tlač");
  recognition!.result("chybné", true, "tlačítko");
  assert.equal(field.value, "Oprav chybné tlačítko");
  assert.equal(inputEvents, 4);
  button.dispatchEvent(new Event("click"));
  assert.equal(button.innerHTML, microphone);
  button.dispatchEvent(new Event("click"));
  field.selectionStart = 6;
  field.selectionEnd = 12;
  recognition!.result("starý", false);
  assert.equal(field.value, "Oprav starý tlačítko");
  recognition!.result("staré", true);
  assert.equal(field.value, "Oprav staré tlačítko");
  assert.equal(inputEvents, 6);
  field.disabled = true;
  sync();
  assert.equal(button.attributes.get("aria-pressed"), "false");
  assert.equal(button.disabled, true);
  recognition!.result("po zastavení", true);
  assert.equal(inputEvents, 6);
  assert.equal((status as unknown as HTMLElement).hidden, true);
});
