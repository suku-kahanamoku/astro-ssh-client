import { useMemo, useState } from "react";
import Select from "react-select";
import { filterChoices } from "../../../../shared/search";
import "../styles/search-select.css";

type Choice = { value: string; label: string; alias?: string };

type Props = {
  id: string;
  label: string;
  placeholder: string;
  options: Choice[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  clearable?: boolean;
  compact?: boolean;
};

export function SearchSelect({
  id,
  label,
  placeholder,
  options,
  value,
  onChange,
  disabled,
  clearable,
  compact,
}: Props) {
  const [input, setInput] = useState("");
  const matches = useMemo(
    () =>
      filterChoices(options, input, (o) => o.label + "\n" + (o.alias ?? "")),
    [options, input],
  );
  return (
    <Select<Choice>
      unstyled
      className={compact ? "search-select compact" : "search-select"}
      classNamePrefix="choice"
      inputId={id}
      instanceId={id}
      aria-label={label}
      placeholder={placeholder}
      isDisabled={disabled}
      isClearable={clearable}
      value={options.find((o) => o.value === value) ?? null}
      onChange={(option) => onChange(option?.value ?? "")}
      inputValue={input}
      onInputChange={(text) => setInput(text)}
      options={matches}
      filterOption={null}
      noOptionsMessage={() => "Žádné výsledky"}
      screenReaderStatus={({ count }) => "Počet výsledků: " + count}
      menuPlacement="auto"
      minMenuHeight={120}
      maxMenuHeight={260}
      tabSelectsValue={false}
      onKeyDown={(event) => {
        if (
          event.key === "Enter" &&
          (!matches.length ||
            (event.target instanceof HTMLInputElement &&
              event.target.getAttribute("aria-expanded") === "false"))
        )
          event.preventDefault();
      }}
    />
  );
}
