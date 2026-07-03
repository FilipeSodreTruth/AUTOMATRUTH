export type Theme = "dark" | "light";
export const THEME_COOKIE = "tc_theme";

// Prioridade: cookie -> stored -> "dark". Qualquer valor != "light" vira "dark".
export function resolveInitialTheme(cookie?: string | null, stored?: string | null): Theme {
  const pick = (cookie && cookie.trim()) || (stored && stored.trim()) || "dark";
  return pick === "light" ? "light" : "dark";
}
