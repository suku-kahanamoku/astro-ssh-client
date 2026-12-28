import { useEffect, useRef, type RefObject } from "react";
import { cancelVoiceInput, mountVoiceInput } from "../client/voice-input";

export function useVoice(
  ref: RefObject<HTMLTextAreaElement | HTMLInputElement | null>,
  disabled = false,
) {
  const sync = useRef<() => void>(undefined);
  useEffect(() => {
    const field = ref.current!;
    sync.current = mountVoiceInput(field);
    const wrapper = field.parentElement!;
    const stop = () => cancelVoiceInput(field);
    window.addEventListener("pagehide", stop);
    return () => {
      stop();
      window.removeEventListener("pagehide", stop);
      wrapper.replaceWith(field);
    };
  }, [ref]);
  useEffect(() => sync.current?.(), [disabled]);
}
