import { useMemo } from "react";
import type { Project } from "../../CoreModule/contracts";
import { SearchSelect } from "../../UIModule/components/SearchSelect";
import { minSearchLength } from "../../../../shared/search";

type Props = {
  id: string;
  projects: Project[];
  managed?: boolean;
  value: string;
  onChange: (id: string) => void;
};

export function ProjectSelect({
  id,
  projects,
  managed,
  value,
  onChange,
}: Props) {
  const options = useMemo(() => {
    const rows = projects.map((p) => ({
      value: p.id,
      label: p.relative,
      alias: p.directory,
    }));
    if (managed)
      rows.unshift({
        value: "workspace",
        label: "Contabo · celý workspace",
        alias: "",
      });
    return rows;
  }, [projects, managed]);
  return (
    <SearchSelect
      id={id}
      label="Projekt"
      placeholder={`Hledat projekt (min. ${minSearchLength} znaky)`}
      options={options}
      value={value}
      onChange={onChange}
      clearable
    />
  );
}
