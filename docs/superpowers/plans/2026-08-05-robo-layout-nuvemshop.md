# Robô de layout (Nuvemshop) — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a new internal-only page (`/robo-layout`) to AutomaTruth that teaches the team
how to install the separate Nuvemshop layout-agent tool (`robo-de-fotos-truthcommerce` repo),
via copyable install commands (not a browser download link), plus a patch-notes entry.

**Architecture:** Fully static content — no new API route, no new DB table. One new page
(`app/robo-layout/page.tsx`, server component, role-gated like the existing `/robo`), one new
client component (`components/LayoutRoboInstallPanel.tsx`, static text + copy-to-clipboard
command blocks), one new sidebar nav entry in `components/AppShell.tsx`, and one new entry in
`lib/patch-notes.ts`.

**Tech Stack:** Next.js App Router (server component page), React client component, lucide-react
icons, existing `components/ui.tsx` (`Card`) and `components/hud` (`Kicker`) primitives, vitest
(`happy-dom` environment + `react-dom/client` for component/page tests, `node` environment for
the pure-function nav test) following the pattern already established in
`tests/pricing-marketplace-ui.test.ts`.

## Global Constraints

- pt-BR em toda UI, mensagens e comentários (ver CLAUDE.md).
- Cores só via CSS custom properties de `app/globals.css` (`--ink`, `--muted`, `--panel`, `--bg`,
  `--neon`, `--ok`, `--warn`, `--info`, `--danger`), aplicadas com `style={{}}` inline — nunca
  classe Tailwind de cor hardcoded (`bg-slate-*`, `text-white`).
- A tela é ferramenta interna de time — nunca visível para `role === "cliente"`.
- Os dois comandos `curl` devem ser copiados **literalmente** do `COMECE-AQUI.md` atual do
  repositório externo (abaixo) — não parafrasear, porque um caractere errado quebra o comando
  no terminal do usuário.
- Não replicar o guia inteiro do repositório externo nesta tela — só os passos de instalação
  (Parte 1) + um link pro guia completo. Isso evita duas fontes de verdade divergindo.
- Testes de JSX seguem o padrão já usado em `tests/pricing-marketplace-ui.test.ts`: ambiente
  `happy-dom` (`// @vitest-environment happy-dom` no topo do arquivo) + `react-dom/client`
  para client components; para o server component (page), chamar a função da página
  diretamente com `@/lib/session` e `next/navigation` mockados via `vi.mock`, igual ao teste
  de `app/precificacao/page.tsx`. O repo não usa `@testing-library` — não introduzir essa
  dependência; o padrão acima já resolve render + interação.

### Os dois comandos exatos (copiados de `COMECE-AQUI.md`, repo `robo-de-fotos-truthcommerce`)

Mac:
```
curl -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/robo-de-fotos-truthcommerce/main/nova-loja.command -o ~/Desktop/nova-loja.command && chmod +x ~/Desktop/nova-loja.command
```

Windows (PowerShell):
```
curl.exe -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/robo-de-fotos-truthcommerce/main/nova-loja.bat -o "$([Environment]::GetFolderPath('Desktop'))\nova-loja.bat"
```

---

## Task 1: Sidebar nav item (Robô de layout)

**Files:**
- Modify: `components/AppShell.tsx:5` (import), `components/AppShell.tsx:20-27` (nav group),
  `components/AppShell.tsx:53-66` (`navGroupsForRole` filter)
- Test: `tests/appshell-role.test.ts`

**Interfaces:**
- Produces: sidebar link `{ href: "/robo-layout", label: "Robô de layout (Nuvemshop)" }` in
  the "Conexões" nav group, hidden when `role === "cliente"`. Later tasks (the page route)
  rely on this exact href.

- [ ] **Step 1: Write the failing test assertions**

Edit `tests/appshell-role.test.ts` to add assertions for the new item, matching the existing
style (one assertion per role block):

```typescript
import { describe, it, expect } from "vitest";
import { navGroupsForRole } from "@/components/AppShell";

describe("navGroupsForRole", () => {
  it("cliente: sem grupo Análises e sem Robô de fotos; mantém Bling/Olist", () => {
    const groups = navGroupsForRole("cliente");
    const labels = groups.flatMap((g) => g.items.map((i) => i.label));
    expect(labels).not.toContain("Robô de fotos");
    expect(labels).not.toContain("Robô de layout (Nuvemshop)");
    expect(groups.find((g) => g.title === "Análises")).toBeUndefined();
    expect(labels).toEqual(expect.arrayContaining(["Projetos", "Importar", "Produtos", "Progresso", "Bling", "Olist"]));
  });
  it("admin: ve tudo, incluindo Clientes", () => {
    const labels = navGroupsForRole("admin").flatMap((g) => g.items.map((i) => i.label));
    expect(labels).toContain("Clientes");
    expect(labels).toContain("Robô de fotos");
    expect(labels).toContain("Robô de layout (Nuvemshop)");
    expect(labels).toContain("Oportunidades");
  });
  it("operador: ve tudo menos Clientes", () => {
    const labels = navGroupsForRole("operador").flatMap((g) => g.items.map((i) => i.label));
    expect(labels).not.toContain("Clientes");
    expect(labels).toContain("Análise de produtos");
    expect(labels).toContain("Robô de layout (Nuvemshop)");
    expect(labels).not.toContain("Oportunidades");
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/appshell-role.test.ts`
Expected: FAIL — `admin`/`operador` cases don't contain "Robô de layout (Nuvemshop)" yet, and
the `cliente` case has nothing to assert against yet (harmless `not.toContain` on a label that
doesn't exist anywhere is not a real check yet — the meaningful failures are the two `toContain`
assertions above).

- [ ] **Step 3: Add the nav item**

In `components/AppShell.tsx`, add `LayoutTemplate` to the lucide-react import on line 5:

```typescript
import { BarChart3, Bot, Boxes, Cable, ChevronRight, FileSpreadsheet, FolderKanban, HelpCircle, KeyRound, LayoutDashboard, LayoutTemplate, Link2, LogOut, Search, Settings, Tags, Users } from "lucide-react";
```

In the "Conexões" group (currently lines 20-27), add the new item after "Robô de fotos":

```typescript
  {
    title: "Conexões",
    items: [
      { href: "/robo", label: "Robô de fotos", icon: Bot },
      { href: "/robo-layout", label: "Robô de layout (Nuvemshop)", icon: LayoutTemplate },
      { href: "/bling", label: "Bling", icon: Link2 },
      { href: "/olist", label: "Olist", icon: Cable }
    ]
  },
```

In `navGroupsForRole` (currently lines 53-66), hide it for `cliente` the same way `/robo` is
hidden:

```typescript
export function navGroupsForRole(role?: string): NavGroup[] {
  return navGroups
    .map((group) => {
      if (role === "cliente" && group.title === "Análises") return null;
      const items = group.items.filter((item) => {
        if (item.href === "/robo" && role === "cliente") return false;
        if (item.href === "/robo-layout" && role === "cliente") return false;
        if (item.href === "/oportunidades" && role !== "admin") return false;
        if (item.href === "/clientes" && role !== "admin") return false;
        return true;
      });
      return items.length ? { ...group, items } : null;
    })
    .filter((group): group is NavGroup => group !== null);
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/appshell-role.test.ts`
Expected: PASS (all 3 tests)

- [ ] **Step 5: Commit**

```bash
git add components/AppShell.tsx tests/appshell-role.test.ts
git commit -m "feat(nav): adiciona item Robô de layout (Nuvemshop) na sidebar"
```

---

## Task 2: Install panel component

**Files:**
- Create: `components/LayoutRoboInstallPanel.tsx`
- Test: `tests/robo-layout-install-panel.test.ts`

**Interfaces:**
- Consumes: `Card` from `@/components/ui` (signature: `Card({ className, ...props }: React.HTMLAttributes<HTMLDivElement>)`).
- Produces: `export function LayoutRoboInstallPanel()` — no props, self-contained, rendered
  directly by the Task 3 page. Also produces the module-private `MAC_COMMAND` /
  `WINDOWS_COMMAND` string constants the test asserts against verbatim (not exported — the
  test duplicates the literal strings, same as the Global Constraints block does).

- [ ] **Step 1: Write the failing test**

```typescript
// @vitest-environment happy-dom
import React, { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LayoutRoboInstallPanel } from "@/components/LayoutRoboInstallPanel";

const MAC_COMMAND =
  'curl -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/robo-de-fotos-truthcommerce/main/nova-loja.command -o ~/Desktop/nova-loja.command && chmod +x ~/Desktop/nova-loja.command';

const WINDOWS_COMMAND =
  'curl.exe -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/robo-de-fotos-truthcommerce/main/nova-loja.bat -o "$([Environment]::GetFolderPath(\'Desktop\'))\\nova-loja.bat"';

describe("LayoutRoboInstallPanel", () => {
  let container: HTMLDivElement;
  let root: Root;
  const writeText = vi.fn().mockResolvedValue(undefined);

  beforeEach(() => {
    (globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean })
      .IS_REACT_ACT_ENVIRONMENT = true;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    writeText.mockClear();
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
  });

  it("mostra os dois comandos exatos e o aviso do Codex", () => {
    act(() => {
      root.render(createElement(LayoutRoboInstallPanel));
    });
    const code = Array.from(container.querySelectorAll("pre code")).map((n) => n.textContent);
    expect(code).toEqual([MAC_COMMAND, WINDOWS_COMMAND]);
    expect(container.textContent).toContain("Codex");
    expect(container.textContent).toContain("Vídeo de uso em breve");
  });

  it("copia o comando do Mac ao clicar em Copiar e mostra 'Copiado'", async () => {
    vi.useFakeTimers();
    act(() => {
      root.render(createElement(LayoutRoboInstallPanel));
    });
    const macButton = Array.from(container.querySelectorAll("button"))[0];

    await act(async () => {
      macButton.click();
      await Promise.resolve();
    });
    expect(writeText).toHaveBeenCalledWith(MAC_COMMAND);
    expect(macButton.textContent).toContain("Copiado");

    await act(async () => {
      vi.advanceTimersByTime(1800);
    });
    expect(macButton.textContent).toContain("Copiar");
    vi.useRealTimers();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/robo-layout-install-panel.test.ts`
Expected: FAIL with a module-not-found error for `@/components/LayoutRoboInstallPanel` (it
doesn't exist yet).

- [ ] **Step 3: Write the component**

```tsx
"use client";

import { useState } from "react";
import { AlertTriangle, Bot, Check, Copy, ExternalLink, Video } from "lucide-react";
import { Card } from "@/components/ui";

const MAC_COMMAND =
  'curl -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/robo-de-fotos-truthcommerce/main/nova-loja.command -o ~/Desktop/nova-loja.command && chmod +x ~/Desktop/nova-loja.command';

const WINDOWS_COMMAND =
  'curl.exe -fsSL https://raw.githubusercontent.com/FilipeSodreTruth/robo-de-fotos-truthcommerce/main/nova-loja.bat -o "$([Environment]::GetFolderPath(\'Desktop\'))\\nova-loja.bat"';

const GUIA_COMPLETO_URL =
  "https://github.com/FilipeSodreTruth/robo-de-fotos-truthcommerce/blob/main/COMECE-AQUI.md";

export function LayoutRoboInstallPanel() {
  const [copied, setCopied] = useState<"mac" | "windows" | null>(null);

  async function copy(text: string, which: "mac" | "windows") {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied(null), 1800);
    } catch {
      /* ignore */
    }
  }

  return (
    <Card className="max-w-2xl p-5">
      <div className="mb-1 flex items-center gap-2">
        <Bot size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold">O que é</h2>
      </div>
      <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
        Um agente de IA que ajusta o layout (CSS/JS/HTML) de temas Nuvemshop das lojas dos
        clientes, sem precisar saber programar. Ele sempre mostra o preview da mudança ao vivo
        e só publica na loja depois que você aprovar.
      </p>

      <div
        className="mb-5 flex items-start gap-2 rounded-card border p-3"
        style={{ borderColor: "var(--warn)", background: "var(--panel)" }}
      >
        <AlertTriangle size={16} className="mt-0.5 shrink-0" style={{ color: "var(--warn)" }} />
        <p className="text-sm" style={{ color: "var(--ink)" }}>
          Quando ele perguntar qual agente usar, escolha sempre <b>Codex</b> (aperte Enter). Não
          escolha Claude para essa ferramenta.
        </p>
      </div>

      <ol className="space-y-4 text-sm" style={{ color: "var(--ink)" }}>
        <li>
          <p className="font-medium">1. Instale o Node</p>
          <p style={{ color: "var(--muted)" }}>
            Abra{" "}
            <a
              href="https://nodejs.org"
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1 font-medium hover:underline"
              style={{ color: "var(--info)" }}
            >
              nodejs.org <ExternalLink size={12} />
            </a>{" "}
            e instale a versão sugerida pelo site (avançar, avançar, concluir).
          </p>
        </li>
        <li>
          <p className="font-medium">2. Instale e logue no Codex</p>
          <p style={{ color: "var(--muted)" }}>
            Siga as instruções em{" "}
            <a
              href="https://developers.openai.com/codex"
              target="_blank"
              rel="noopener"
              className="inline-flex items-center gap-1 font-medium hover:underline"
              style={{ color: "var(--info)" }}
            >
              developers.openai.com/codex <ExternalLink size={12} />
            </a>
            . Precisa de uma conta ChatGPT/Codex — peça acesso ao time se não tiver.
          </p>
        </li>
        <li>
          <p className="font-medium">3. Copie e cole o comando de instalação</p>
          <p className="mb-2" style={{ color: "var(--muted)" }}>
            Abra o Terminal (Mac: <code>Cmd + Espaço</code>, digite <code>Terminal</code>;
            Windows: tecla Windows, digite <code>powershell</code>), cole o comando do seu
            sistema e aperte Enter. Vai aparecer um arquivo <code>nova-loja</code> na área de
            trabalho.
          </p>
          <div className="space-y-3">
            <CommandBlock
              label="Mac"
              command={MAC_COMMAND}
              copied={copied === "mac"}
              onCopy={() => copy(MAC_COMMAND, "mac")}
            />
            <CommandBlock
              label="Windows (PowerShell)"
              command={WINDOWS_COMMAND}
              copied={copied === "windows"}
              onCopy={() => copy(WINDOWS_COMMAND, "windows")}
            />
          </div>
        </li>
      </ol>

      <p className="mt-4 text-xs" style={{ color: "var(--muted)" }}>
        Depois de instalado, dê dois cliques no <code>nova-loja</code> sempre que for ajustar o
        layout de uma loja. Veja o passo a passo completo (uso do dia a dia, problemas comuns)
        em{" "}
        <a
          href={GUIA_COMPLETO_URL}
          target="_blank"
          rel="noopener"
          className="inline-flex items-center gap-1 font-medium hover:underline"
          style={{ color: "var(--info)" }}
        >
          COMECE-AQUI.md <ExternalLink size={12} />
        </a>
        .
      </p>

      <div
        className="mt-5 flex aspect-video items-center justify-center rounded-card border border-dashed"
        style={{ borderColor: "var(--line)", color: "var(--muted)" }}
      >
        <div className="flex flex-col items-center gap-2 text-sm">
          <Video size={20} />
          Vídeo de uso em breve
        </div>
      </div>
    </Card>
  );
}

function CommandBlock({
  label, command, copied, onCopy
}: { label: string; command: string; copied: boolean; onCopy: () => void }) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs font-medium" style={{ color: "var(--muted)" }}>{label}</span>
        <button
          onClick={onCopy}
          className="inline-flex items-center gap-1 rounded-full border px-2 py-1 text-xs font-medium hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
        >
          {copied ? <><Check size={13} /> Copiado</> : <><Copy size={13} /> Copiar</>}
        </button>
      </div>
      <pre className="overflow-x-auto rounded-control px-3 py-2 text-xs" style={{ background: "var(--bg)", color: "var(--ink)", border: "1px solid var(--line)" }}>
        <code>{command}</code>
      </pre>
    </div>
  );
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/robo-layout-install-panel.test.ts`
Expected: PASS (both tests)

- [ ] **Step 5: Typecheck**

Run: `npx tsc --noEmit`
Expected: no new errors referencing `LayoutRoboInstallPanel.tsx`

- [ ] **Step 6: Commit**

```bash
git add components/LayoutRoboInstallPanel.tsx tests/robo-layout-install-panel.test.ts
git commit -m "feat(robo-layout): cria painel de instalação do robô de layout Nuvemshop"
```

---

## Task 3: Page route

**Files:**
- Create: `app/robo-layout/page.tsx`
- Test: `tests/robo-layout-page.test.ts`

**Interfaces:**
- Consumes: `getSessionUser()` and `isCliente()` from `@/lib/session` (already used identically
  in `app/robo/page.tsx`); `AppShell` from `@/components/AppShell`; `Kicker` from
  `@/components/hud`; `LayoutRoboInstallPanel` from Task 2 (no props).
- Produces: route `/robo-layout`, matching the href added to the sidebar in Task 1. Default
  export `RoboLayoutPage` (async function, no arguments) — the test imports this exact name.

- [ ] **Step 1: Write the failing test**

```typescript
import React, { type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { redirect } = vi.hoisted(() => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  })
}));
vi.mock("next/navigation", () => ({ redirect }));

const { getSessionUser, isCliente } = vi.hoisted(() => ({
  getSessionUser: vi.fn(),
  isCliente: vi.fn((user: { role?: string } | null) => user?.role === "cliente")
}));
vi.mock("@/lib/session", () => ({ getSessionUser, isCliente }));

import RoboLayoutPage from "@/app/robo-layout/page";
import { LayoutRoboInstallPanel } from "@/components/LayoutRoboInstallPanel";

function hasComponent(node: ReactNode, component: unknown): boolean {
  if (!React.isValidElement(node)) return false;
  if (node.type === component) return true;
  const props = node.props as { children?: ReactNode };
  return React.Children.toArray(props.children).some((child) =>
    hasComponent(child, component)
  );
}

describe("RoboLayoutPage", () => {
  beforeEach(() => {
    redirect.mockClear();
    getSessionUser.mockReset();
    isCliente.mockClear();
  });

  it("redireciona para /login sem sessao", async () => {
    getSessionUser.mockResolvedValue(null);
    await expect(RoboLayoutPage()).rejects.toThrow("REDIRECT:/login");
  });

  it("redireciona cliente para /dashboard", async () => {
    getSessionUser.mockResolvedValue({ id: "u1", role: "cliente" });
    await expect(RoboLayoutPage()).rejects.toThrow("REDIRECT:/dashboard");
  });

  it("admin ve o painel de instalacao, sem redirecionar", async () => {
    getSessionUser.mockResolvedValue({ id: "u1", role: "admin" });
    const page = await RoboLayoutPage();
    expect(hasComponent(page, LayoutRoboInstallPanel)).toBe(true);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("operador ve o painel de instalacao", async () => {
    getSessionUser.mockResolvedValue({ id: "u2", role: "operador" });
    const page = await RoboLayoutPage();
    expect(hasComponent(page, LayoutRoboInstallPanel)).toBe(true);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/robo-layout-page.test.ts`
Expected: FAIL with a module-not-found error for `@/app/robo-layout/page` (it doesn't exist
yet).

- [ ] **Step 3: Write the page**

```tsx
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Kicker } from "@/components/hud";
import { LayoutRoboInstallPanel } from "@/components/LayoutRoboInstallPanel";
import { getSessionUser, isCliente } from "@/lib/session";

export default async function RoboLayoutPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isCliente(user)) redirect("/dashboard");

  return (
    <AppShell role={user.role}>
      <div className="mb-6">
        <Kicker>FERRAMENTA</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>
          Robô de layout (Nuvemshop)
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Instale o agente que ajusta o layout das lojas Nuvemshop dos clientes.
        </p>
      </div>
      <LayoutRoboInstallPanel />
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/robo-layout-page.test.ts`
Expected: PASS (all 4 tests)

- [ ] **Step 5: Typecheck**

Run: `npx tsc --noEmit`
Expected: no new errors

- [ ] **Step 6: Commit**

```bash
git add app/robo-layout/page.tsx tests/robo-layout-page.test.ts
git commit -m "feat(robo-layout): cria a rota /robo-layout"
```

---

## Task 4: Patch notes entry

**Files:**
- Modify: `lib/patch-notes.ts:9` (top of `PATCH_NOTES` array)

**Interfaces:**
- Consumes: `PatchNote` type already defined at the top of the file (`{ date, title,
  description }`) — no changes to the type.

No test needed — this is a static data array already covered by the type checker; there's no
existing test file for `patch-notes.ts` content (only the type/rendering elsewhere), and this
plan should not introduce one for a single literal array entry.

- [ ] **Step 1: Add the entry at the top of `PATCH_NOTES`**

Insert as the new first element (use today's commit date when you actually commit this — the
project convention is "data do commit", so if you commit this on a different day than
2026-08-05, update the `date` field to match):

```typescript
export const PATCH_NOTES: PatchNote[] = [
  {
    date: "2026-08-05",
    title: "Robô de layout Nuvemshop",
    description:
      "Nova tela (\"Robô de layout (Nuvemshop)\" na barra lateral) com o passo a passo pra instalar o agente que ajusta CSS/JS/HTML das lojas Nuvemshop dos clientes, incluindo o comando pronto pra copiar no Mac e no Windows."
  },
  {
    date: "2026-08-04",
    title: "Título padronizado entre produtos parecidos",
    description:
      "Ao gerar o título de um produto, o sistema agora olha outros produtos parecidos já gerados no mesmo projeto e reaproveita o mesmo padrão de estrutura (ex.: mesma linha de produto com medidas diferentes saem com o título no mesmo formato)."
  },
  {
    date: "2026-08-03",
    title: "Aprovar todas as fotos de uma vez",
    description:
      "Na galeria de imagens geradas por IA, um botão novo aprova de uma vez todas as fotos prontas, sem precisar clicar produto a produto."
  }
];
```

- [ ] **Step 2: Typecheck**

Run: `npx tsc --noEmit`
Expected: no new errors

- [ ] **Step 3: Commit**

```bash
git add lib/patch-notes.ts
git commit -m "docs(patch-notes): anuncia a tela do robô de layout Nuvemshop"
```

---

## Task 5: Full verification

**Files:** none (verification only)

- [ ] **Step 1: Run the full test suite**

Run: `npm test`
Expected: all tests pass, including the 3 in `tests/appshell-role.test.ts` (Task 1), the 2 in
`tests/robo-layout-install-panel.test.ts` (Task 2), and the 4 in `tests/robo-layout-page.test.ts`
(Task 3)

- [ ] **Step 2: Full typecheck**

Run: `npx tsc --noEmit`
Expected: no errors

- [ ] **Step 3: Lint**

Run: `npm run lint`
Expected: no errors

- [ ] **Step 4: Manual browser check**

Start the dev server (`npm run dev`), log in as each role and confirm:
- `admin` and `operador`: "Robô de layout (Nuvemshop)" appears in the sidebar under
  "Conexões"; clicking it loads `/robo-layout` with the two command blocks; clicking "Copiar"
  on each shows "Copiado" for ~1.8s and the clipboard actually contains the right command.
- `cliente`: the sidebar item does not appear; navigating directly to `/robo-layout` redirects
  to `/dashboard`.
- Not logged in: navigating to `/robo-layout` redirects to `/login`.
- The "Novidades" panel on `/projects` (internal roles only) shows the new patch-notes entry
  at the top.

- [ ] **Step 5: Cite counts in the session changelog**

Per `HANDOFF.md` convention: after the suite + typecheck pass, add a `HANDOFF.md` entry for
this session citing the test file count and total test count from the `npm test` output.
