import { effortLabels } from "../../CoreModule/contracts";
import type { useModels } from "../hooks/useModels";
export function PromptOptions({
  options,
}: {
  options: ReturnType<typeof useModels>;
}) {
  const { models, model, effort, levels, changeModel, changeEffort } = options;
  return (
    <div className="prompt-options">
      <label>
        Model
        <select
          id="prompt-model"
          className="select select-sm"
          value={model}
          disabled={!models?.length}
          onChange={(e) => changeModel(e.target.value)}
        >
          {!model && (
            <option value="">
              {!models
                ? "Načítám modely…"
                : models.length
                  ? "Výchozí model"
                  : "Modely nedostupné"}
            </option>
          )}
          {model && !models?.some((m) => m.model === model) && (
            <option disabled value={model}>
              {model}
            </option>
          )}
          {models?.map((m) => (
            <option key={m.model} value={m.model}>
              {m.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Náročnost
        <select
          id="prompt-effort"
          className="select select-sm"
          disabled={!levels.length}
          value={effort}
          onChange={(e) => changeEffort(e.target.value)}
        >
          <option value="">Výchozí</option>
          {effort && !levels.some((x) => x === effort) && (
            <option disabled value={effort}>
              {effort}
            </option>
          )}
          {levels.map((level) => (
            <option key={level} value={level}>
              {effortLabels[level]}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
