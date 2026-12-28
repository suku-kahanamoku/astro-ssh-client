import { keys, queries } from "../../CoreModule/queries/client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { PromptModel, PromptSettings } from "../../CoreModule/contracts";
import { api } from "../../CoreModule/client/api";
import { toast } from "../../UIModule/providers/notifications";

export function useModels(existing: boolean, saved?: PromptSettings) {
  const { data, error } = useQuery(
    {
      queryKey: keys.models,
      queryFn: ({ signal }) => api<PromptModel[]>("models", undefined, signal),
      staleTime: 60000,
    },
    queries,
  );
  const models = data ?? (error ? [] : undefined);
  const [edit, setEdit] = useState<PromptSettings>();
  useEffect(() => {
    if (error)
      toast.warning(
        "Seznam modelů není dostupný. Codex použije nastavení relace.",
      );
  }, [error]);
  const initial = models?.find((m) => m.isDefault) ?? models?.[0];
  const current =
    edit ??
    (existing
      ? saved
      : { model: initial?.model, effort: initial?.defaultEffort });
  const model = current?.model ?? "";
  const effort = current?.effort ?? "";
  const levels = models?.find((m) => m.model === model)?.efforts ?? [];
  function changeModel(value: string) {
    setEdit({
      model: value,
      effort:
        value === saved?.model
          ? saved.effort
          : models?.find((m) => m.model === value)?.defaultEffort,
    });
  }
  const settings: PromptSettings =
    (!existing || edit) && models?.some((m) => m.model === model)
      ? { model, effort: levels.find((x) => x === effort) }
      : {};
  return {
    models,
    model,
    effort,
    levels,
    changeModel,
    changeEffort: (value: string) =>
      setEdit({ model, effort: value || undefined }),
    settings,
    submitted: () => setEdit((prev) => (prev === edit ? undefined : prev)),
  };
}
