"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";

// tone="sidebar": versao para superficies da moldura (usa os tokens --sidebar-*),
// sem precisar de overrides !important no caller.
export function ThemeToggle({ className, tone = "panel" }: { className?: string; tone?: "panel" | "sidebar" }) {
  const { theme, toggle } = useTheme();
  const sidebar = tone === "sidebar";
  const style = {
    borderColor: sidebar ? "var(--sidebar-muted)" : "var(--line-neutral)",
    background: sidebar ? "var(--sidebar-bg)" : "var(--panel)",
    color: sidebar ? "var(--sidebar-text)" : "var(--ink)",
    "--tw-ring-color": sidebar ? "var(--sidebar-accent)" : "var(--accent)",
    "--tw-ring-offset-color": sidebar ? "var(--sidebar-bg)" : "var(--panel)"
  } as React.CSSProperties;
  return (
    <button
      type="button"
      onClick={toggle}
      title={theme === "dark" ? "Mudar para claro" : "Mudar para escuro"}
      aria-label="Alternar tema"
      className={`focus-ring flex h-8 w-8 items-center justify-center rounded-full border-[1.5px] transition-colors ${
        sidebar ? "hover:bg-[color:var(--sidebar-item-active)]" : "hover:bg-[color:var(--panel-inset)]"
      } ${className ?? ""}`}
      style={style}
    >
      {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
    </button>
  );
}
