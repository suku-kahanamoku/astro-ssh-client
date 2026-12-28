// Only fixed tool URLs may leave the console origin after Google sign-in.
export function toolReturn(next: string | null) {
  if (next === "/test/mailpit/" || next === "/test/adminer/")
    return "https://sorry-jako.eu" + next;
  return "";
}
