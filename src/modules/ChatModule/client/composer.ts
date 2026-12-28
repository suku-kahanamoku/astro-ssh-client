import { toast } from "../../UIModule/providers/notifications";
export function mountComposer(
  field: HTMLTextAreaElement,
  key: string,
  previous?: () => string,
) {
  const storageKey = "workspace-draft:" + key;
  function fit() {
    field.style.height = "auto";
    field.style.height = field.scrollHeight + 2 + "px";
  }
  function update() {
    fit();
    try {
      if (field.value) sessionStorage.setItem(storageKey, field.value);
      else sessionStorage.removeItem(storageKey);
    } catch {
      // Storage may be disabled or full. Editing still works.
    }
  }
  try {
    field.value ||= sessionStorage.getItem(storageKey) ?? "";
  } catch {
    // Private browsing may disable storage.
  }
  const controller = new AbortController();
  const { signal } = controller;
  field.addEventListener("input", update, { signal });
  window.addEventListener("resize", fit, { signal });
  const frame = requestAnimationFrame(fit);
  field.addEventListener(
    "keydown",
    (event) => {
      if (event.isComposing || event.shiftKey || event.altKey) return;
      if (event.key === "ArrowUp" && !field.value && previous) {
        insert(previous());
        return;
      }
      if (event.key !== "Enter") return;
      const shortcut = event.metaKey || event.ctrlKey;
      if (!shortcut && !matchMedia("(pointer: fine)").matches) return;
      const submit = field.form?.querySelector<HTMLButtonElement>(
        'button[type="submit"]',
      );
      // Keep queue and steer explicit while Codex is busy.
      if (!submit || submit.disabled || submit.hidden || !field.value.trim())
        return;
      event.preventDefault();
      submit.click();
    },
    { signal },
  );

  function insert(value: string) {
    if (field.disabled || !value) return;
    const addition = (field.value ? "\n\n" : "") + value;
    if (field.value.length + addition.length > field.maxLength) {
      toast.warning("Text se do promptu nevejde.");
      return;
    }
    field.value += addition;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
    field.dispatchEvent(new Event("input", { bubbles: true }));
    field.scrollTop = field.scrollHeight;
  }
  return {
    insert,
    dispose() {
      controller.abort();
      cancelAnimationFrame(frame);
    },
    clear() {
      field.value = "";
      update();
    },
  };
}
