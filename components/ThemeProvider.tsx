"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { resolveInitialTheme, THEME_COOKIE, type Theme } from "@/lib/theme";

type Ctx = { theme: Theme; toggle: () => void; setTheme: (t: Theme) => void };
const ThemeContext = createContext<Ctx | null>(null);

function persist(theme: Theme) {
  try {
    localStorage.setItem(THEME_COOKIE, theme);
    document.cookie = `${THEME_COOKIE}=${theme}; path=/; max-age=31536000; samesite=lax`;
  } catch { /* storage indisponivel */ }
}

// Salva a escolha na CONTA (servidor) para persistir entre dispositivos. O
// cookie+localStorage ja cobrem a sessao atual; se isto falhar, nao ha prejuizo.
function syncToAccount(theme: Theme) {
  try {
    void fetch("/api/me/theme", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ theme }),
      keepalive: true
    });
  } catch { /* offline/sem sessao */ }
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<Theme>("dark");

  // Sincroniza com o que o script anti-flash ja aplicou no <html>.
  useEffect(() => {
    const current = document.documentElement.getAttribute("data-theme");
    setThemeState(resolveInitialTheme(current, null));
  }, []);

  const setTheme = useCallback((t: Theme) => {
    setThemeState(t);
    document.documentElement.setAttribute("data-theme", t);
    persist(t);
    syncToAccount(t);
  }, []);

  const toggle = useCallback(() => {
    setThemeState((prev) => {
      const next: Theme = prev === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      persist(next);
      syncToAccount(next);
      return next;
    });
  }, []);

  return <ThemeContext.Provider value={{ theme, toggle, setTheme }}>{children}</ThemeContext.Provider>;
}

export function useTheme(): Ctx {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme deve ser usado dentro de ThemeProvider");
  return ctx;
}
