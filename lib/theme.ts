export type Theme = "dark" | "light";
export const THEME_COOKIE = "tc_theme";

// Prioridade: cookie -> stored -> "dark". Qualquer valor != "light" vira "dark".
export function resolveInitialTheme(cookie?: string | null, stored?: string | null): Theme {
  const pick = (cookie && cookie.trim()) || (stored && stored.trim()) || "dark";
  return pick === "light" ? "light" : "dark";
}

// Valida a entrada de uma escolha explicita de tema (API/login). Retorna o tema
// se for "dark" ou "light"; caso contrario null (entrada invalida).
export function normalizeThemeInput(value: unknown): Theme | null {
  return value === "dark" || value === "light" ? value : null;
}
