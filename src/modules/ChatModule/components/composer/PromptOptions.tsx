import { SlidersHorizontal } from "lucide-react";
import { SearchSelect } from "../../../UIModule/components/SearchSelect";
import { effortLabels } from "../../../CoreModule/contracts";
import type { useModels } from "../../hooks/useModels";
export function PromptOptions({
  options,
}: {
  options: ReturnType<typeof useModels>;
}) {
  const { models, model, effort, levels, changeModel, changeEffort } = options;
  const selected = levels.find((level) => level === effort);
  return (
    <div className="prompt-options">
      <SearchSelect
        id="prompt-model"
        label="Model"
        compact
        value={model}
        disabled={!models?.length}
        onChange={changeModel}
        placeholder={
          model ||
          (!models
            ? "Načítám modely…"
            : models.length
              ? "Výchozí model"
              : "Modely nedostupné")
        }
        options={
          models?.map((m) => ({
            value: m.model,
            label: m.name,
            alias: m.model,
          })) ?? []
        }
      />
      <label
        className="effort-setting"
        title={
          "Náročnost · " +
          (selected ? effortLabels[selected] : effort || "Výchozí")
        }
      >
        <SlidersHorizontal size={17} aria-hidden />
        <span className="sr-only">Náročnost</span>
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
