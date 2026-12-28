export const minSearchLength = 3;

function normalize(text: string) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function filterChoices<T>(
  choices: T[],
  input: string,
  searchText: (choice: T) => string,
): T[] {
  const query = normalize(input.trim());
  if (Array.from(query).length < minSearchLength) return choices;
  return choices.filter((choice) =>
    normalize(searchText(choice)).includes(query),
  );
}
