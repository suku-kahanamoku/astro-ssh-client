import {
  effortLabels,
  type PromptModel,
  type PromptSettings,
} from "../contracts";
import { api, element } from "./api";

export function mountPromptOptions(existing = false) {
  const model = element<HTMLSelectElement>("prompt-model");
  const effort = element<HTMLSelectElement>("prompt-effort");
  let models: PromptModel[] | undefined;
  let saved: PromptSettings | undefined;
  let edited = false;

  function renderEffort(preferred?: string) {
    const current = models?.find((m) => m.model === model.value);
    const levels = current?.efforts ?? [];
    effort.replaceChildren(
      new Option("Výchozí", ""),
      ...levels.map((level) => new Option(effortLabels[level], level)),
    );
    if (preferred && !levels.some((level) => level === preferred)) {
      const recorded = new Option(
        Object.hasOwn(effortLabels, preferred)
          ? effortLabels[preferred as keyof typeof effortLabels]
          : preferred,
        preferred,
      );
      recorded.disabled = true;
      effort.append(recorded);
    }
    effort.value = preferred ?? "";
    effort.disabled = !levels.length;
  }

  function render() {
    if (!models || (existing && !saved) || edited) return;
    const initial = models.find((m) => m.isDefault) ?? models[0];
    const current = existing ? saved?.model : initial?.model;
    model.replaceChildren(...models.map((m) => new Option(m.name, m.model)));
    if (!current) {
      model.prepend(
        new Option(models.length ? "Výchozí model" : "Modely nedostupné", ""),
      );
    } else if (!models.some((m) => m.model === current)) {
      model.prepend(new Option(current, current));
      model.options[0].disabled = true;
    }
    model.value = current ?? "";
    model.disabled = !models.length;
    renderEffort(existing ? saved?.effort : initial?.defaultEffort);
  }

  model.addEventListener("change", () => {
    edited = true;
    renderEffort(
      model.value === saved?.model
        ? saved?.effort
        : models?.find((m) => m.model === model.value)?.defaultEffort,
    );
  });
  effort.addEventListener("change", () => {
    edited = true;
  });
  void api<PromptModel[]>("models").then(
    (catalog) => {
      models = catalog;
      render();
    },
    () => {
      models = [];
      render();
    },
  );

  function get(): PromptSettings {
    if ((existing && !edited) || !models?.some((m) => m.model === model.value))
      return {};
    return {
      model: model.value,
      effort: effort.selectedOptions[0]?.disabled
        ? undefined
        : effort.value || undefined,
    };
  }

  return {
    get,
    sync(settings: PromptSettings) {
      if (
        saved &&
        settings.model === saved.model &&
        settings.effort === saved.effort
      )
        return;
      saved = settings;
      render();
    },
    submitted(settings: PromptSettings) {
      const current = get();
      if (
        settings.model === current.model &&
        settings.effort === current.effort
      )
        edited = false;
    },
  };
}
