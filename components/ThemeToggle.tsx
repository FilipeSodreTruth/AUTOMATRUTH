"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";

export function ThemeToggle({ className }: { className?: string }) {
  const { theme, toggle } = useTheme();
  return (
    <button
      type="button"
      onClick={toggle}
      title={theme === "dark" ? "Mudar para claro" : "Mudar para escuro"}
      aria-label="Alternar tema"
      className={`focus-ring flex h-8 w-8 items-center justify-center rounded-full border-[1.5px] bg-[color:var(--panel)] text-[color:var(--ink)] transition-colors hover:bg-[color:var(--panel-inset)] ${className ?? ""}`}
      style={{ borderColor: "var(--line-neutral)" }}
    >
      {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
    </button>
  );
}
