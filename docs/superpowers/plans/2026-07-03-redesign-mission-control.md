# Redesign visual "Mission Control" — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trocar a camada visual do AUTOMATRUTH para a linguagem "Mission Control" (HUD sci-fi), dual-mode (escuro padrão + claro blueprint), chocante nas vitrines / calmo nas bancadas, sem alterar nenhuma funcionalidade, rota, dado ou API.

**Architecture:** Uma fundação de design (tokens CSS dual-mode + fonte mono + `ThemeProvider` + primitivas HUD reutilizáveis) é construída primeiro; depois o shell e cada página passam a consumir esses tokens/primitivas. Lógica pura nova (resolver tema, thresholds de score, pontos de sparkline, guarda de reduced-motion) é feita por TDD; reskins de página existente são verificados por `tsc` + `next build` + QA visual, mantendo dados e handlers intactos.

**Tech Stack:** Next.js (App Router), React, TypeScript, Tailwind CSS, `next/font/google` (DM Sans + JetBrains Mono), Vitest. Sem novas dependências npm.

## Global Constraints

- **Camada visual apenas:** nenhuma mudança em `app/api/**`, `lib/**` de negócio, Prisma, rotas, ou libs de UI. Toda função existente permanece idêntica.
- **Dual-mode** via CSS vars comutadas por `:root[data-theme="dark"|"light"]`; **padrão escuro fixo** (sem "seguir o SO" no v1) + toggle manual persistido (cookie + localStorage).
- **Sidebar sempre escura** (`--sidebar-bg: #0b0f0d`) nos dois temas.
- **Vitrine vs Bancada:** vitrines (`login`, `dashboard`, `projects`, `ranking`, `usage`, abertura do `sourcing`) usam HUD no auge (glow, grid, motion vivo); bancadas (`products`, `products/[id]`, `import`, `precificacao`+`historico`, `settings`, `projects/[id]/history`, tabela do sourcing) usam HUD sóbrio/veloz (sem glow forte, motion mínimo, densidade alta).
- **Verde de texto no claro = `#16A34A`** (contraste AA); verde neon `#31DF48` só em fill/CTA/barras (com texto escuro por cima). Verde neon nunca é cor de texto sobre fundo claro.
- **Motion** sempre atrás de `@media (prefers-reduced-motion: reduce)` (desliga animações). Bancadas nunca animam além de hover/estado.
- **Tipografia:** DM Sans (UI) + JetBrains Mono (dados HUD: números, SKU/GTIN, taxas, kickers), ambas self-hosted via `next/font` (sem CDN em runtime).
- **APIs dos componentes base** (`Button`, `Input`, `Textarea`, `Select`, `Card`, `LinkButton`) permanecem as mesmas — só o estilo muda (as ~14 páginas os consomem).
- **Acessibilidade:** foco visível (anel verde), status por texto+cor (Chips com rótulo), alvos de toque ≥ 32px.
- Cada fase deixa o app **funcionando, buildando e mergeável** (incremental, sem big-bang).

---

## File Structure

**Fundação (Fase 1):**
- `app/globals.css` — reescrito: tokens dual-mode + utilidades de motion + `prefers-reduced-motion`.
- `tailwind.config.ts` — aponta cores/fontes para os tokens novos.
- `app/layout.tsx` — adiciona JetBrains Mono, script anti-flash de tema, envolve com `ThemeProvider`.
- `lib/theme.ts` — lógica pura: `resolveInitialTheme`, `THEME_COOKIE`, tipo `Theme`.
- `tests/theme.test.ts` — testes de `resolveInitialTheme`.
- `components/ThemeProvider.tsx` — contexto de tema (client): aplica `data-theme`, persiste, expõe `useTheme`.
- `components/ThemeToggle.tsx` — botão sol/lua.
- `components/hud/index.tsx` — primitivas: `Kicker`, `StatTile`, `Sparkline`, `LaneBar`, `Chip`, `Score`, `GridBackdrop`, `Panel`, `CountUp`.
- `lib/hud.ts` — lógica pura das primitivas: `scoreTone`, `sparklinePoints`.
- `tests/hud.test.ts` — testes de `scoreTone` e `sparklinePoints`.
- `components/ui.tsx` — reestilizado para os tokens (APIs mantidas).

**Shell (Fase 2):**
- `components/AppShell.tsx` — sidebar/topbar no novo estilo + toggle de tema.

**Vitrines (Fase 3):** `app/login/page.tsx`, `app/dashboard/page.tsx` (+ `components/dashboard/*`), `app/projects/page.tsx`, `app/ranking/page.tsx`, `app/usage/page.tsx`, abertura de `app/sourcing/page.tsx`.

**Bancadas (Fase 4):** `app/products/page.tsx`, `app/products/[id]/page.tsx`, `app/import/page.tsx`, `app/precificacao/page.tsx` (+ `historico`), `app/settings/page.tsx` (+ painéis), `app/projects/[id]/history/page.tsx`, tabela de `app/sourcing/page.tsx`.

**Polimento (Fase 5):** varredura de motion, contraste e responsivo — sem novos arquivos.

---

## FASE 1 — FUNDAÇÃO

### Task 1: Tokens dual-mode + utilidades de motion (`globals.css` + tailwind)

**Files:**
- Modify: `app/globals.css` (reescrever o `:root` e adicionar temas + motion)
- Modify: `tailwind.config.ts` (cores/sombra apontando p/ tokens novos; fonte mono)

**Interfaces:**
- Produces: CSS vars `--bg,--panel,--line,--line-neutral,--neon,--green-text,--ink,--muted,--sidebar-bg,--sidebar-item-active,--sidebar-text,--sidebar-muted,--glow` (comutadas por `data-theme`); classes de motion `.hud-rise,.hud-fill,.hud-pulse,.hud-scan`; tokens semânticos `--ok,--warn,--info,--danger`. Tailwind `font-mono` → `--font-mono`.

- [ ] **Step 1: Reescrever `app/globals.css`**

```css
@tailwind base;
@tailwind components;
@tailwind utilities;

/* ================= Mission Control — tokens dual-mode ================= */
:root, :root[data-theme="dark"] {
  --bg: #050607;
  --panel: #0b0f0d;
  --line: rgba(49,223,72,.16);
  --line-neutral: #1c241e;
  --neon: #31DF48;
  --green-text: #31DF48;
  --ink: #e7ffe9;
  --muted: #7c8a80;
  --glow: 0 0 16px rgba(49,223,72,.5);

  --ok: #31DF48; --warn: #eab308; --info: #22d3ee; --danger: #f87171;

  /* Sidebar — SEMPRE escura nos dois temas */
  --sidebar-bg: #0b0f0d;
  --sidebar-item-active: rgba(49,223,72,.10);
  --sidebar-text: #b7c3ba;
  --sidebar-muted: #6c7a70;

  /* Tailwind hsl compat (mantidos p/ classes existentes) */
  --background: 220 20% 3%;
  --foreground: 140 60% 95%;
  --border: 140 40% 20%;

  --font-family: var(--font-dm-sans), 'DM Sans', sans-serif;
}

:root[data-theme="light"] {
  --bg: #F5F7F4;
  --panel: #FFFFFF;
  --line: rgba(22,163,74,.22);
  --line-neutral: #DDE7DD;
  --neon: #31DF48;
  --green-text: #16A34A;
  --ink: #0f1a12;
  --muted: #5b6b60;
  --glow: none;

  --ok: #16A34A; --warn: #b45309; --info: #0891b2; --danger: #dc2626;

  --sidebar-bg: #0b0f0d;
  --sidebar-item-active: rgba(49,223,72,.14);
  --sidebar-text: #b7c3ba;
  --sidebar-muted: #6c7a70;

  --background: 140 20% 96%;
  --foreground: 140 30% 8%;
  --border: 140 20% 88%;
}

* { box-sizing: border-box; }

body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: var(--font-family);
  -webkit-font-smoothing: antialiased;
}

a { color: inherit; text-decoration: none; }

.focus-ring {
  @apply focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2;
  --tw-ring-color: var(--neon);
}

/* ================= Motion (só vitrines aplicam as classes) ================= */
@keyframes hudRise { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }
@keyframes hudFill { from { width: 0; } }
@keyframes hudPulse { 0%,100% { box-shadow: var(--glow); } 50% { box-shadow: 0 0 26px rgba(49,223,72,.75); } }
@keyframes hudScan { to { transform: translateY(24px); } }

.hud-rise { animation: hudRise .5s cubic-bezier(.2,.7,.2,1) both; }
.hud-fill { animation: hudFill .8s cubic-bezier(.2,.7,.2,1) both; }
.hud-pulse { animation: hudPulse 3.2s ease-in-out infinite; }
.hud-scan::after {
  content: ""; position: absolute; inset: 0; pointer-events: none;
  background: repeating-linear-gradient(0deg, rgba(255,255,255,.03) 0 2px, transparent 2px 4px);
  animation: hudScan 6s linear infinite;
}

@media (prefers-reduced-motion: reduce) {
  .hud-rise, .hud-fill, .hud-pulse { animation: none !important; }
  .hud-scan::after { animation: none !important; }
  * { scroll-behavior: auto !important; }
}
```

- [ ] **Step 2: Atualizar `tailwind.config.ts`**

Trocar o bloco `theme.extend` para referenciar os tokens novos e a fonte mono (mantendo `fontFamily.sans`):

```ts
    fontFamily: {
      sans: ["var(--font-dm-sans)", "DM Sans", "sans-serif"],
      mono: ["var(--font-mono)", "ui-monospace", "SFMono-Regular", "Menlo", "monospace"]
    },
    colors: {
      border: "hsl(var(--border))",
      background: "hsl(var(--background))",
      foreground: "hsl(var(--foreground))",
      bg: "var(--bg)",
      panel: "var(--panel)",
      line: "var(--line)",
      neon: "var(--neon)",
      "green-text": "var(--green-text)",
      ink: "var(--ink)",
      muted: "var(--muted)",
      ok: "var(--ok)", warn: "var(--warn)", info: "var(--info)", danger: "var(--danger)",
      sidebar: {
        bg: "var(--sidebar-bg)",
        active: "var(--sidebar-item-active)",
        text: "var(--sidebar-text)",
        muted: "var(--sidebar-muted)"
      }
    },
    borderRadius: { card: "14px", control: "10px" },
    boxShadow: {
      soft: "0 8px 24px rgba(0,0,0,.25)",
      card: "0 1px 2px rgba(0,0,0,.3)"
    }
```

- [ ] **Step 3: Verificar build**

Run: `npx next build`
Expected: build conclui sem erro. (As páginas ainda usam classes antigas; o app fica temporariamente com tema escuro herdado — normal, será refinado nas fases seguintes.)

- [ ] **Step 4: Commit**

```bash
git add app/globals.css tailwind.config.ts
git commit -m "feat(ui): tokens dual-mode Mission Control + utilidades de motion"
```

---

### Task 2: Fonte mono + script anti-flash de tema (`layout.tsx`)

**Files:**
- Modify: `app/layout.tsx`

**Interfaces:**
- Consumes: `ThemeProvider` (Task 3) — este task deixa o import preparado; se a Task 3 ainda não existir na ordem de execução, o implementador cria o `ThemeProvider` junto. (Ordem recomendada: Task 3 antes do wrap.)
- Produces: variável CSS `--font-mono` no `<html>`; `data-theme` aplicado antes da hidratação (sem flash).

- [ ] **Step 1: Reescrever `app/layout.tsx`**

```tsx
import type { Metadata } from "next";
import { DM_Sans, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import { ThemeProvider } from "@/components/ThemeProvider";

const dmSans = DM_Sans({ subsets: ["latin"], variable: "--font-dm-sans" });
const jetbrains = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: "Truth Commerce",
  description: "Plataforma de curadoria e precificacao para Mercado Livre."
};

// Aplica o tema salvo ANTES da hidratacao (evita flash). Padrao: escuro.
const themeScript = `(function(){try{var t=document.cookie.match(/(?:^|; )tc_theme=([^;]+)/);t=t?t[1]:(localStorage.getItem('tc_theme')||'dark');document.documentElement.setAttribute('data-theme',t==='light'?'light':'dark');}catch(e){document.documentElement.setAttribute('data-theme','dark');}})();`;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR" className={`${dmSans.variable} ${jetbrains.variable}`} suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
```

- [ ] **Step 2: Verificar tipos/build**

Run: `npx tsc --noEmit`
Expected: sem erros (após a Task 3 existir). Se rodar isolado antes da Task 3, o import de `ThemeProvider` falha — execute a Task 3 primeiro.

- [ ] **Step 3: Commit**

```bash
git add app/layout.tsx
git commit -m "feat(ui): fonte JetBrains Mono + script anti-flash de tema"
```

---

### Task 3: Lógica de tema + `ThemeProvider` + `ThemeToggle`

**Files:**
- Create: `lib/theme.ts`
- Create: `tests/theme.test.ts`
- Create: `components/ThemeProvider.tsx`
- Create: `components/ThemeToggle.tsx`

**Interfaces:**
- Produces:
  - `lib/theme.ts`: `type Theme = "dark" | "light"`; `const THEME_COOKIE = "tc_theme"`; `function resolveInitialTheme(cookie?: string | null, stored?: string | null): Theme` (prioridade cookie → stored → "dark"; qualquer valor != "light" vira "dark").
  - `ThemeProvider`: contexto client que aplica `data-theme` no `<html>` e persiste; hook `useTheme(): { theme: Theme; toggle: () => void; setTheme: (t: Theme) => void }`.
  - `ThemeToggle`: botão que chama `toggle()` e mostra sol/lua.

- [ ] **Step 1: Escrever o teste que falha (`tests/theme.test.ts`)**

```ts
import { describe, it, expect } from "vitest";
import { resolveInitialTheme } from "@/lib/theme";

describe("resolveInitialTheme", () => {
  it("prioriza o cookie quando presente", () => {
    expect(resolveInitialTheme("light", "dark")).toBe("light");
    expect(resolveInitialTheme("dark", "light")).toBe("dark");
  });
  it("cai no stored quando nao ha cookie", () => {
    expect(resolveInitialTheme(null, "light")).toBe("light");
    expect(resolveInitialTheme(undefined, "dark")).toBe("dark");
  });
  it("padrao escuro sem cookie nem stored, e valor invalido vira dark", () => {
    expect(resolveInitialTheme(null, null)).toBe("dark");
    expect(resolveInitialTheme("roxo", null)).toBe("dark");
    expect(resolveInitialTheme("", "")).toBe("dark");
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/theme.test.ts`
Expected: FAIL — `resolveInitialTheme is not a function`.

- [ ] **Step 3: Implementar `lib/theme.ts`**

```ts
export type Theme = "dark" | "light";
export const THEME_COOKIE = "tc_theme";

// Prioridade: cookie -> stored -> "dark". Qualquer valor != "light" vira "dark".
export function resolveInitialTheme(cookie?: string | null, stored?: string | null): Theme {
  const pick = (cookie && cookie.trim()) || (stored && stored.trim()) || "dark";
  return pick === "light" ? "light" : "dark";
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/theme.test.ts`
Expected: PASS (3 testes).

- [ ] **Step 5: Implementar `components/ThemeProvider.tsx`**

```tsx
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
  }, []);

  const toggle = useCallback(() => {
    setThemeState((prev) => {
      const next: Theme = prev === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      persist(next);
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
```

- [ ] **Step 6: Implementar `components/ThemeToggle.tsx`**

```tsx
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
      className={`focus-ring flex h-8 w-8 items-center justify-center rounded-[10px] transition-colors hover:bg-white/10 ${className ?? ""}`}
      style={{ color: "var(--sidebar-muted)" }}
    >
      {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
    </button>
  );
}
```

- [ ] **Step 7: Verificar tipos**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 8: Commit**

```bash
git add lib/theme.ts tests/theme.test.ts components/ThemeProvider.tsx components/ThemeToggle.tsx
git commit -m "feat(ui): ThemeProvider dual-mode + toggle + resolveInitialTheme (TDD)"
```

---

### Task 4: Primitivas HUD + lógica pura

**Files:**
- Create: `lib/hud.ts`
- Create: `tests/hud.test.ts`
- Create: `components/hud/index.tsx`

**Interfaces:**
- Consumes: `useTheme` não é necessário (as primitivas usam só tokens CSS).
- Produces:
  - `lib/hud.ts`: `type Tone = "ok"|"warn"|"info"|"danger"|"muted"`; `function scoreTone(value: number, highMin?: number, mediumMin?: number): "ok"|"warn"|"danger"` (default highMin=85, mediumMin=65); `function sparklinePoints(values: number[], w?: number, h?: number): string` (retorna atributo `points` do `<polyline>` SVG; lista vazia → "").
  - `components/hud/index.tsx`: `Kicker`, `StatTile`, `Sparkline`, `LaneBar`, `Chip`, `Score`, `GridBackdrop`, `Panel`, `CountUp` (todos tipados; APIs abaixo).

- [ ] **Step 1: Escrever o teste que falha (`tests/hud.test.ts`)**

```ts
import { describe, it, expect } from "vitest";
import { scoreTone, sparklinePoints } from "@/lib/hud";

describe("scoreTone", () => {
  it("faixas padrao: >=85 ok, >=65 warn, senao danger", () => {
    expect(scoreTone(94)).toBe("ok");
    expect(scoreTone(85)).toBe("ok");
    expect(scoreTone(67)).toBe("warn");
    expect(scoreTone(65)).toBe("warn");
    expect(scoreTone(38)).toBe("danger");
  });
  it("respeita thresholds custom", () => {
    expect(scoreTone(70, 90, 60)).toBe("warn");
    expect(scoreTone(95, 90, 60)).toBe("ok");
    expect(scoreTone(50, 90, 60)).toBe("danger");
  });
});

describe("sparklinePoints", () => {
  it("lista vazia -> string vazia", () => {
    expect(sparklinePoints([])).toBe("");
  });
  it("mapeia valores para pontos x,y dentro de w x h; maior valor no topo (y menor)", () => {
    const pts = sparklinePoints([0, 10], 100, 20).split(" ");
    expect(pts).toHaveLength(2);
    const [x0, y0] = pts[0].split(",").map(Number);
    const [x1, y1] = pts[1].split(",").map(Number);
    expect(x0).toBe(0);
    expect(x1).toBe(100);
    expect(y0).toBe(20);   // menor valor -> base
    expect(y1).toBe(0);    // maior valor -> topo
  });
  it("valores iguais nao geram divisao por zero (y no meio)", () => {
    const pts = sparklinePoints([5, 5], 100, 20).split(" ");
    expect(pts[0].split(",")[1]).toBe("10");
    expect(pts[1].split(",")[1]).toBe("10");
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/hud.test.ts`
Expected: FAIL — `scoreTone is not a function`.

- [ ] **Step 3: Implementar `lib/hud.ts`**

```ts
export type Tone = "ok" | "warn" | "info" | "danger" | "muted";

// Faixa do score -> tom. Defaults alinhados a Setting.highScoreMin/mediumScoreMin.
export function scoreTone(value: number, highMin = 85, mediumMin = 65): "ok" | "warn" | "danger" {
  if (value >= highMin) return "ok";
  if (value >= mediumMin) return "warn";
  return "danger";
}

// Pontos "x,y x,y ..." p/ <polyline> SVG. Maior valor no topo (y menor). Vazio -> "".
export function sparklinePoints(values: number[], w = 100, h = 20): string {
  if (!values.length) return "";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const stepX = values.length > 1 ? w / (values.length - 1) : 0;
  return values
    .map((v, i) => {
      const x = Math.round(i * stepX);
      const y = span === 0 ? h / 2 : Math.round(h - ((v - min) / span) * h);
      return `${x},${y}`;
    })
    .join(" ");
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/hud.test.ts`
Expected: PASS (5 testes).

- [ ] **Step 5: Implementar `components/hud/index.tsx`**

```tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { scoreTone, sparklinePoints, type Tone } from "@/lib/hud";

// Kicker: rotulo "◢ TEXTO" em mono verde.
export function Kicker({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <p className={cn("font-mono text-[10px] font-bold tracking-[.2em]", className)} style={{ color: "var(--green-text)" }}>
      ◢ {children}
    </p>
  );
}

// GridBackdrop: fundo grid blueprint (absoluto, sutil). So em vitrines.
export function GridBackdrop({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none absolute inset-0 opacity-50", className)}
      style={{
        backgroundImage:
          "linear-gradient(var(--line) 1px,transparent 1px),linear-gradient(90deg,var(--line) 1px,transparent 1px)",
        backgroundSize: "26px 26px"
      }}
    />
  );
}

// Panel: cartao base HUD. variant "flat" (bancada) | "showcase" (vitrine, com faixa).
export function Panel({
  className, variant = "flat", ...props
}: React.HTMLAttributes<HTMLDivElement> & { variant?: "flat" | "showcase" }) {
  return (
    <div
      className={cn(
        "relative overflow-hidden rounded-[14px] border",
        variant === "showcase" && "before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-[var(--neon)]",
        className
      )}
      style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      {...props}
    />
  );
}

// CountUp: numero que sobe. Respeita reduced-motion (mostra o valor final direto).
export function CountUp({ value, duration = 900, className }: { value: number; duration?: number; className?: string }) {
  const [display, setDisplay] = useState(value);
  const raf = useRef<number | null>(null);
  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { setDisplay(value); return; }
    const start = performance.now();
    const from = 0;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      setDisplay(Math.round(from + (value - from) * p));
      if (p < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => { if (raf.current) cancelAnimationFrame(raf.current); };
  }, [value, duration]);
  return <span className={className}>{display.toLocaleString("pt-BR")}</span>;
}

// Sparkline: mini grafico a partir de number[].
export function Sparkline({ values, className, w = 100, h = 24 }: { values: number[]; className?: string; w?: number; h?: number }) {
  const points = sparklinePoints(values, w, h);
  if (!points) return null;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} className={className} aria-hidden>
      <polyline points={points} fill="none" stroke="var(--neon)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// StatTile: numero gigante + label + sparkline opcional. accent -> verde.
export function StatTile({
  label, value, accent = false, spark, showcase = false, className
}: { label: string; value: React.ReactNode; accent?: boolean; spark?: number[]; showcase?: boolean; className?: string }) {
  return (
    <Panel variant={showcase ? "showcase" : "flat"} className={cn("p-4", showcase && "hud-rise", className)}>
      <p className="font-mono text-[9px] uppercase tracking-[.14em]" style={{ color: "var(--muted)" }}>{label}</p>
      <div
        className="mt-1.5 font-mono text-[28px] font-extrabold leading-none"
        style={{ color: accent ? "var(--green-text)" : "var(--ink)", textShadow: showcase ? "var(--glow)" : "none" }}
      >
        {value}
      </div>
      {spark && spark.length > 0 && <div className="mt-2"><Sparkline values={spark} /></div>}
    </Panel>
  );
}

// LaneBar: barra de fila que preenche (e brilha no dark).
export function LaneBar({ label, pct, animate = false }: { label: string; pct: number; animate?: boolean }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div className="mt-2 flex items-center gap-2">
      <span className="w-14 shrink-0 text-[10px]" style={{ color: "var(--muted)" }}>{label}</span>
      <div className="h-[7px] flex-1 overflow-hidden rounded-[4px]" style={{ background: "var(--line)" }}>
        <div
          className={cn("h-full rounded-[4px]", animate && "hud-fill")}
          style={{ width: `${clamped}%`, background: "var(--neon)", boxShadow: "var(--glow)" }}
        />
      </div>
      <span className="w-8 text-right font-mono text-[10px] font-bold" style={{ color: "var(--ink)" }}>{clamped}%</span>
    </div>
  );
}

const TONE_VARS: Record<Tone, { fg: string; bg: string; bd: string }> = {
  ok:     { fg: "var(--ok)",     bg: "rgba(49,223,72,.12)",  bd: "var(--line)" },
  warn:   { fg: "var(--warn)",   bg: "rgba(234,179,8,.12)",  bd: "rgba(234,179,8,.25)" },
  info:   { fg: "var(--info)",   bg: "rgba(34,211,238,.10)", bd: "rgba(34,211,238,.22)" },
  danger: { fg: "var(--danger)", bg: "rgba(248,113,113,.12)",bd: "rgba(248,113,113,.25)" },
  muted:  { fg: "var(--muted)",  bg: "transparent",          bd: "var(--line)" }
};

// Chip: status pill (texto + cor, nao so cor).
export function Chip({ tone = "muted", children }: { tone?: Tone; children: React.ReactNode }) {
  const t = TONE_VARS[tone];
  return (
    <span
      className="inline-flex items-center rounded-full px-2 py-0.5 text-[9px] font-bold tracking-[.04em]"
      style={{ color: t.fg, background: t.bg, border: `1px solid ${t.bd}` }}
    >
      {children}
    </span>
  );
}

// Score: numero mono colorido por faixa.
export function Score({ value, highMin, mediumMin }: { value: number; highMin?: number; mediumMin?: number }) {
  const tone = scoreTone(value, highMin, mediumMin);
  const color = tone === "ok" ? "var(--ok)" : tone === "warn" ? "var(--warn)" : "var(--danger)";
  return <span className="font-mono font-extrabold" style={{ color }}>{value}</span>;
}
```

- [ ] **Step 6: Verificar tipos e testes**

Run: `npx tsc --noEmit && npx vitest run tests/hud.test.ts`
Expected: tsc sem erros; 5 testes verdes.

- [ ] **Step 7: Commit**

```bash
git add lib/hud.ts tests/hud.test.ts components/hud/index.tsx
git commit -m "feat(ui): primitivas HUD (StatTile/LaneBar/Chip/Score/Sparkline/CountUp) + logica pura (TDD)"
```

---

### Task 5: Reestilizar componentes base (`ui.tsx`) para os tokens

**Files:**
- Modify: `components/ui.tsx`

**Interfaces:**
- Consumes: tokens da Task 1.
- Produces: `Button`, `LinkButton`, `Card`, `Input`, `Textarea`, `Select` com **as mesmas APIs/props de hoje**, porém estilizados nos tokens (funcionam nos dois temas). Nenhuma página muda de assinatura.

- [ ] **Step 1: Reescrever `components/ui.tsx` mantendo as APIs**

```tsx
import Link from "next/link";
import { cn } from "@/lib/utils";

export function Button({
  className, variant = "primary", ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost" }) {
  const variants = {
    primary: "bg-[var(--neon)] text-black hover:brightness-110",
    secondary: "border text-[color:var(--ink)] hover:bg-[color:var(--line)]",
    danger: "bg-[var(--danger)] text-white hover:brightness-110",
    ghost: "text-[color:var(--muted)] hover:bg-[color:var(--line)]"
  };
  return (
    <button
      className={cn(
        "focus-ring inline-flex h-10 items-center justify-center gap-2 rounded-[10px] px-4 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-60",
        variants[variant],
        className
      )}
      style={props.disabled ? undefined : (variant === "secondary" || variant === "ghost" ? { borderColor: "var(--line)" } : undefined)}
      {...props}
    />
  );
}

export function LinkButton({ className, href, children }: { className?: string; href: string; children: React.ReactNode }) {
  return (
    <Link
      className={cn("focus-ring inline-flex h-9 items-center justify-center rounded-[10px] bg-[var(--neon)] px-3 text-sm font-medium text-black", className)}
      href={href}
    >
      {children}
    </Link>
  );
}

export function Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("rounded-[14px] border shadow-card", className)}
      style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      {...props}
    />
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn("focus-ring h-10 w-full rounded-[10px] border px-3 text-sm", className)}
      style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn("focus-ring min-h-24 w-full rounded-[10px] border px-3 py-2 text-sm", className)}
      style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
      {...props}
    />
  );
}

export function Select({ className, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn("focus-ring h-10 w-full rounded-[10px] border px-3 text-sm", className)}
      style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
      {...props}
    />
  );
}
```

- [ ] **Step 2: Verificar build (as páginas consomem estes componentes)**

Run: `npx tsc --noEmit && npx next build`
Expected: sem erros; build conclui.

- [ ] **Step 3: Commit**

```bash
git add components/ui.tsx
git commit -m "feat(ui): reestiliza componentes base para tokens dual-mode (APIs intactas)"
```

**Fim da Fase 1.** O app já buildar no tema novo; próximas fases refinam shell e páginas.

---

## FASE 2 — SHELL

### Task 6: `AppShell` no estilo Mission Control + toggle de tema

**Files:**
- Modify: `components/AppShell.tsx`

**Interfaces:**
- Consumes: `ThemeToggle` (Task 3), tokens (Task 1). Mantém a mesma `nav` e o rodapé (usuário/logout).
- Produces: shell reestilizado; nenhuma prop nova exposta (mesma assinatura `AppShell({ children })`).

**Contrato de design (aplicar mantendo toda a estrutura/rotas atuais):**
- Sidebar: `background: var(--sidebar-bg)`; itens usam `var(--sidebar-text)`, ativo com `var(--sidebar-item-active)` + ícone `var(--neon)` + marcador `▸`; logo com foguete em quadrado `var(--neon)` (glow só no dark via `box-shadow: var(--glow)`).
- Rodapé da sidebar: adicionar `<ThemeToggle />` ao lado do bloco de usuário/logout.
- Conteúdo (`<main>`): `background: var(--bg)`; manter `lg:pl-56` e paddings.
- Topbar mobile: mesmos itens, cores dos tokens (`--sidebar-bg`, `--sidebar-text`).
- Kicker/labels em `font-mono` onde fizer sentido (nome do app pode manter DM Sans).

- [ ] **Step 1: Aplicar os tokens no `AppShell.tsx`** — substituir as cores hex hardcoded (`#161616`, `#31DF48`, `#262626`, `#D4D4D4`, etc.) pelas CSS vars correspondentes (`--sidebar-bg`, `--neon`, `--sidebar-item-active`, `--sidebar-text`, `--sidebar-muted`), e importar/renderizar `ThemeToggle` no rodapé. Manter `nav`, ícones lucide, rotas e o handler de logout exatamente como estão.

- [ ] **Step 2: Verificar build**

Run: `npx tsc --noEmit && npx next build`
Expected: sem erros.

- [ ] **Step 3: Verificação visual manual**

Run: `npm run dev` → abrir o app, alternar tema pelo toggle. Confirmar: sidebar escura nos dois temas, item ativo destacado, nav e logout funcionando, sem flash de tema ao recarregar.

- [ ] **Step 4: Commit**

```bash
git add components/AppShell.tsx
git commit -m "feat(ui): AppShell Mission Control + toggle de tema na sidebar"
```

---

## FASE 3 — VITRINES

> Cada task de vitrine: **preserva 100% dos dados/handlers da página** e só troca a apresentação, aplicando primitivas HUD e classes de motion. Verificação padrão ao fim de cada uma: `npx tsc --noEmit && npx next build` verdes + QA visual (`npm run dev`) confirmando que a função da tela continua idêntica. Commit ao final.

### Task 7: `login` (vitrine)

**Files:** Modify: `app/login/page.tsx` (e o form client que ele usa, se houver).

**Contrato:** tela cheia `background: var(--bg)` com `GridBackdrop` + brilho radial verde no topo; marca (foguete) centralizada; card de login usando `Panel variant="showcase"`; inputs/botão via `ui.tsx`; kicker `◢ ACESSO`. Preservar submit, validação e fluxo de auth atuais.

- [ ] Aplicar o contrato. Verificar: `npx tsc --noEmit && npx next build`. QA: login funciona nos dois temas. Commit `feat(ui): login Mission Control`.

### Task 8: `dashboard` (vitrine)

**Files:** Modify: `app/dashboard/page.tsx`, `components/dashboard/*` conforme necessário (só apresentação).

**Contrato:** "Central de Operações". Cabeçalho com `Kicker` de status + título grande. Linha de `StatTile showcase` (ex.: produtos na fila, geração/min como `accent`, exportados) — usar `CountUp` nos números e `spark` quando houver série. Bloco de `LaneBar animate` por time, se os dados existirem (senão manter os widgets atuais no estilo novo). **Todos os painéis e ações já presentes** (WorkflowActions, BlingProjectPanel, RobotImagesPanel, grid de produtos, etc.) permanecem — apenas reestilizados com `Panel`/tokens. Não remover nenhuma funcionalidade.

- [ ] Aplicar o contrato. Verificar: `npx tsc --noEmit && npx next build`. QA: dashboard mostra os mesmos dados/ações. Commit `feat(ui): dashboard Central de Operacoes`.

### Task 9: `projects` (vitrine)

**Files:** Modify: `app/projects/page.tsx` (+ componentes de card/criação usados).

**Contrato:** grid de cards de projeto com `Panel variant="showcase"`, título mono, contadores. Preservar criar/editar/arquivar/excluir/restaurar (lixeira) e navegação para o projeto.

- [ ] Aplicar. Verificar build. QA: CRUD de projetos intacto. Commit `feat(ui): projects grid Mission Control`.

### Task 10: `ranking` (vitrine)

**Files:** Modify: `app/ranking/page.tsx`.

**Contrato:** pódio/tabela com destaque HUD (números mono, `Chip`/`Score` onde couber). Preservar geração de ranking e filtros existentes.

- [ ] Aplicar. Verificar build. QA. Commit `feat(ui): ranking Mission Control`.

### Task 11: `usage` (vitrine)

**Files:** Modify: `app/usage/page.tsx`.

**Contrato:** medidores Codex (janela 5h/semana) como "gauges" de console — usar `LaneBar`/`StatTile`/`Panel showcase`. Preservar os dados de `CodexUsage` e sua atualização.

- [ ] Aplicar. Verificar build. QA. Commit `feat(ui): usage gauges Mission Control`.

### Task 12: `sourcing` — abertura (vitrine)

**Files:** Modify: `app/sourcing/page.tsx` (só a área de abertura/resumo; a tabela de itens é bancada na Task 18).

**Contrato:** cabeçalho/resumo em HUD (kicker, StatTiles do lote). Preservar criação de batch, análise por item e persistência atuais.

- [ ] Aplicar. Verificar build. QA. Commit `feat(ui): sourcing abertura Mission Control`.

---

## FASE 4 — BANCADAS

> Cada task de bancada: **HUD sóbrio** (sem glow forte, `Panel variant="flat"`, sem classes de motion além de hover/estado, densidade alta). Preserva 100% dos dados/handlers. Verificação padrão: `npx tsc --noEmit && npx next build` + QA visual. Commit ao final.

### Task 13: `products` (bancada — lista)

**Files:** Modify: `app/products/page.tsx` (+ componentes de tabela/toolbar usados).

**Contrato:** toolbar (busca/filtros/importar) + tabela densa: nome, `SKU` em `font-mono`/`var(--muted)`, `Score` colorido, `Chip` de status, ação `⋯`. Hover suave (`background: var(--line)` leve). Preservar seleção, filtros, paginação, ações em massa e navegação para `products/[id]`.

- [ ] Aplicar. Verificar build. QA: filtros/seleção/ações batem. Commit `feat(ui): products lista (bancada)`.

### Task 14: `products/[id]` (bancada — revisão item a item, CRÍTICA)

**Files:** Modify: `app/products/[id]/page.tsx` (+ componentes de revisão/candidatos/geração usados).

**Contrato:** layout denso e calmo. Painéis `flat` para: candidatos ML, decisão, geração de copy, geração de imagem, export Bling. Números/SKU em mono, `Chip` de status, `Score` nos matches. **Zero** perda de função: escolher candidato, salvar decisão, gerar/rejeitar copy e imagem, exportar — tudo idêntico. Motion mínimo (nenhuma animação que atrapalhe o fluxo).

- [ ] Aplicar. Verificar build. QA cuidadoso: revisar um produto ponta a ponta nos dois temas. Commit `feat(ui): products/[id] revisao (bancada)`.

### Task 15: `import` (bancada)

**Files:** Modify: `app/import/page.tsx` (+ componentes de importação).

**Contrato:** área de colar/upload/wizard em `Panel flat`; feedback de linhas (importadas/falhas/proibidas) com `Chip`. Preservar todos os modos de importação (paste/csv/drag/bulk) e o resultado linha a linha.

- [ ] Aplicar. Verificar build. QA. Commit `feat(ui): import (bancada)`.

### Task 16: `precificacao` + `precificacao/historico` (bancada)

**Files:** Modify: `app/precificacao/page.tsx`, `app/precificacao/historico/page.tsx`.

**Contrato:** tabelas de precificação com números em `font-mono`, `Chip` de competitividade. Preservar rodadas de precificação, competidores, revisão e histórico.

- [ ] Aplicar. Verificar build. QA. Commit `feat(ui): precificacao (bancada)`.

### Task 17: `settings` + painéis (bancada)

**Files:** Modify: `app/settings/page.tsx`, `components/IntegrationsPanel.tsx`, `components/BlingProjectPanel.tsx`, `components/UsersPanel.tsx`, `components/TeamsPanel.tsx`, `components/AuditLogPanel.tsx`, `components/SettingsForm.tsx`.

**Contrato:** cada painel vira `Panel flat` com cabeçalho (ícone + título). Preservar TODAS as funções: integrações, Bling, **Times e chaves OpenAI** (criar/editar/ativar/excluir, badge ✓/✗ de chave presente), Usuários (criar/senha/papel/atribuir time + aviso de cobertura), Auditoria, Configurações. Chips ✓/✗ podem usar `Chip tone="ok"|"danger"`.

- [ ] Aplicar. Verificar build. QA: gerir time/usuário/integração funciona. Commit `feat(ui): settings + paineis (bancada)`.

### Task 18: `projects/[id]/history` + tabela do `sourcing` (bancada)

**Files:** Modify: `app/projects/[id]/history/page.tsx`, `app/sourcing/page.tsx` (a parte da tabela de itens).

**Contrato:** timeline/tabela sóbrias em `Panel flat`, mono nos números. Preservar histórico do projeto e a tabela/análise de itens do sourcing.

- [ ] Aplicar. Verificar build. QA. Commit `feat(ui): history + sourcing tabela (bancada)`.

---

## FASE 5 — POLIMENTO

### Task 19: Motion final + `prefers-reduced-motion`

**Files:** Modify: pontuais nas vitrines (Fase 3) conforme a varredura.

- [ ] **Step 1:** Percorrer as vitrines e garantir que as classes de motion (`hud-rise`, `hud-fill`, `hud-pulse`, `hud-scan`) estão aplicadas com consistência (entrada de StatTiles, preenchimento de LaneBars, pulso de destaques) e **só** em vitrines.
- [ ] **Step 2:** Ativar `prefers-reduced-motion: reduce` no SO (ou DevTools → Rendering → Emulate) e confirmar que TODAS as animações somem e o app fica utilizável.
- [ ] **Step 3:** `npx next build` verde.
- [ ] **Step 4:** Commit `chore(ui): consistencia de motion + reduced-motion`.

### Task 20: QA de contraste (AA) e responsivo

**Files:** ajustes pontuais de token/estilo onde necessário.

- [ ] **Step 1:** Nas telas-chave (dashboard, products, products/[id], settings), nos **dois temas**, conferir contraste de texto vs fundo (AA): usar o inspetor/contraste do DevTools. Corrigir qualquer par abaixo de AA ajustando `--ink`/`--muted`/`--green-text` (sem quebrar a identidade).
- [ ] **Step 2:** Conferir responsivo/mobile (topbar mobile + tabelas com scroll horizontal em `overflow-x:auto`).
- [ ] **Step 3:** Rodar a suíte inteira: `npx vitest run` (deve seguir verde; ajustar apenas testes que dependam de texto/estrutura de UI alterada). `npx next build` verde.
- [ ] **Step 4:** Commit `chore(ui): QA de contraste AA + responsivo`.

---

## Self-Review (autor)

- **Cobertura do spec:** tokens dual-mode (T1), fonte mono + anti-flash (T2), tema/toggle (T3), primitivas HUD (T4), base ui (T5), shell (T6), vitrines login/dashboard/projects/ranking/usage/sourcing (T7–T12), bancadas products/[id]/import/precificacao/settings/history/sourcing-table (T13–T18), motion+reduced (T19), contraste+responsivo (T20). Todas as seções do spec mapeadas. ✓
- **Não-objetivos:** nenhum task toca `app/api/**`, `lib/**` de negócio, Prisma, rotas ou libs. ✓
- **Consistência de tipos:** `Theme`/`resolveInitialTheme`/`THEME_COOKIE` (T2/T3), `scoreTone`/`sparklinePoints`/`Tone` (T4), APIs de `ui.tsx` mantidas (T5) — nomes batem entre tasks. ✓
- **Testes:** lógica pura nova é TDD (theme, hud); reskins verificados por tsc+build+QA visual (apropriado p/ camada visual, sem harness de teste de UI no repo). ✓
