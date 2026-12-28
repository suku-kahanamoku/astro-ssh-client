export const promptLimit = 100_000;
export const promptError = "Zadej neprázdný prompt do 100 000 znaků.";
export function normalizedPrompt(value: unknown) {
  if (typeof value !== "string" || value.length > promptLimit) return;
  return value.trim() || undefined;
}
