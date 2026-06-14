"use client";

import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

// Alterna claro/escuro: liga/desliga a classe .dark no <html> e salva em
// localStorage. O script no layout aplica o tema antes da pintura (sem flash).
export function ThemeToggle() {
  const [dark, setDark] = useState(false);

  useEffect(() => {
    setDark(document.documentElement.classList.contains("dark"));
  }, []);

  function toggle() {
    const next = !document.documentElement.classList.contains("dark");
    document.documentElement.classList.toggle("dark", next);
    try { localStorage.setItem("theme", next ? "dark" : "light"); } catch { /* ignora */ }
    setDark(next);
  }

  return (
    <button
      type="button"
      onClick={toggle}
      title={dark ? "Modo claro" : "Modo noturno"}
      aria-label={dark ? "Ativar modo claro" : "Ativar modo noturno"}
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md hover:bg-white/10"
      style={{ color: "var(--sidebar-text-muted)" }}
    >
      {dark ? <Sun size={15} /> : <Moon size={15} />}
    </button>
  );
}
