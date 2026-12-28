import { useMemo, useState } from "react";
import { filterChoices, minSearchLength } from "../../../../shared/search";
import type { Project } from "../../core/contracts";
import { Field } from "../../ui/components";

export function useProjectSearch(projects?: Project[]) {
  const [query, setQuery] = useState("");
  const results = useMemo(
    () => filterChoices(projects ?? [], query, (p) => p.relative + "\n" + p.directory),
    [projects, query],
  );
  const field = (
    <Field
      label="Hledat projekt"
      placeholder={`Název nebo cesta (min. ${minSearchLength} znaky)`}
      value={query}
      onChangeText={setQuery}
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="search"
    />
  );
  return { results, field };
}
