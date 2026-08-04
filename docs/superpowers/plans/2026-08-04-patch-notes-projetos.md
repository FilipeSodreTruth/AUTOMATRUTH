# Seção "Novidades" na tela de Projetos - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mostrar um painel "Novidades" no topo da tela `/projects`, só pra usuários internos, com as últimas features visíveis ao usuário — e deixar uma convenção documentada (`CLAUDE.md`) pra manter essa lista atualizada a cada feature nova.

**Architecture:** Um arquivo de dados estático (`lib/patch-notes.ts`, sem tabela no banco) alimenta um componente de apresentação simples (`components/PatchNotesPanel.tsx`), renderizado condicionalmente em `app/projects/page.tsx` só quando `!isCliente(user)`. Sem estado, sem fetch, sem rastreio de leitura.

**Tech Stack:** Next.js App Router (React Server Component), TypeScript, Tailwind (via `components/hud`).

## Global Constraints

- Público: só `role !== "cliente"` (admin + operador veem; cliente não vê).
- Fonte de dados: arquivo estático versionado no repo (`lib/patch-notes.ts`), NUNCA tabela no banco - sem migration.
- Sem rastreio de leitura/"não lido" por usuário - sempre mostra as N mais recentes.
- Mostra as 5 entradas mais recentes (`PATCH_NOTES.slice(0, 5)`).
- Visual: painel simples sempre visível, mesmo vocabulário visual da tela (`Panel`/`Kicker` de `components/hud`).
- Sem teste automatizado dedicado (decisão do spec: componente de apresentação estático, sem lógica condicional além de slice/map) - `tsc --noEmit` cobre erros de tipo.
- Entrada nova em `PATCH_NOTES` sempre vai no TOPO do array (mais recente primeiro).

---

### Task 1: Arquivo de dados `lib/patch-notes.ts`

**Files:**
- Create: `lib/patch-notes.ts`

**Interfaces:**
- Consumes: nada.
- Produces: `export type PatchNote = { date: string; title: string; description: string }` e `export const PATCH_NOTES: PatchNote[]`.

- [ ] **Step 1: Criar o arquivo**

```ts
export type PatchNote = {
  date: string; // "YYYY-MM-DD"
  title: string;
  description: string;
};

// Mais recente PRIMEIRO - toda entrada nova entra no TOPO do array (ver
// CLAUDE.md na raiz do repo pra convencao de quando adicionar uma entrada).
export const PATCH_NOTES: PatchNote[] = [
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

- [ ] **Step 2: Verificar compilação**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 3: Commit**

```bash
git add lib/patch-notes.ts
git commit -m "feat(patch-notes): dados das novidades (lib/patch-notes.ts)"
```

---

### Task 2: Componente `PatchNotesPanel`

**Files:**
- Create: `components/PatchNotesPanel.tsx`

**Interfaces:**
- Consumes: `PatchNote` (Task 1, `@/lib/patch-notes`); `Panel`, `Kicker` de `@/components/hud`.
- Produces: `export function PatchNotesPanel({ notes }: { notes: PatchNote[] })`. Se `notes` vier vazio, o componente não renderiza nada (`null`) - protege contra o caso (hoje impossível, mas defensivo) de `PATCH_NOTES` ficar vazio.

- [ ] **Step 1: Criar o componente**

```tsx
import { Kicker, Panel } from "@/components/hud";
import type { PatchNote } from "@/lib/patch-notes";

function formatPatchNoteDate(date: string): string {
  const [year, month, day] = date.split("-");
  return `${day}/${month}/${year}`;
}

// Painel estatico de "Novidades" - sem estado, sem fetch, sem rastreio de
// leitura. So renderiza o que o chamador passar em `notes` (ver PATCH_NOTES
// em lib/patch-notes.ts e a convencao de manter isso atualizado no CLAUDE.md).
export function PatchNotesPanel({ notes }: { notes: PatchNote[] }) {
  if (!notes.length) return null;
  return (
    <Panel variant="flat" className="mb-6 p-5">
      <Kicker>NOVIDADES</Kicker>
      <ul className="mt-3 space-y-3">
        {notes.map((note) => (
          <li key={`${note.date}-${note.title}`}>
            <div className="flex flex-wrap items-baseline gap-2">
              <span className="text-xs font-medium" style={{ color: "var(--muted)" }}>
                {formatPatchNoteDate(note.date)}
              </span>
              <span className="text-sm font-semibold" style={{ color: "var(--ink)" }}>
                {note.title}
              </span>
            </div>
            <p className="mt-0.5 text-sm" style={{ color: "var(--muted)" }}>
              {note.description}
            </p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
```

- [ ] **Step 2: Verificar compilação**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 3: Commit**

```bash
git add components/PatchNotesPanel.tsx
git commit -m "feat(patch-notes): componente PatchNotesPanel"
```

---

### Task 3: Integração em `app/projects/page.tsx`

**Files:**
- Modify: `app/projects/page.tsx`

**Interfaces:**
- Consumes: `PatchNotesPanel` (Task 2), `PATCH_NOTES` (Task 1), `isCliente` (já existe em `@/lib/session`, ao lado de `isAdmin`/`getSessionUser` já importados neste arquivo).
- Produces: nenhuma interface nova (página, não um módulo consumido por outro código).

- [ ] **Step 1: Adicionar os imports**

No topo de `app/projects/page.tsx`, trocar:

```ts
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { ProjectsBoard } from "@/components/ProjectsBoard";
import { PlanBanner } from "@/components/clientes/PlanBanner";
import { Kicker } from "@/components/hud";
import { getUsageForUser } from "@/lib/client-account-db";
import { PROJECT_COOKIE, adoptLegacyProducts } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";
import { cookies } from "next/headers";
```

por:

```ts
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { PatchNotesPanel } from "@/components/PatchNotesPanel";
import { ProjectsBoard } from "@/components/ProjectsBoard";
import { PlanBanner } from "@/components/clientes/PlanBanner";
import { Kicker } from "@/components/hud";
import { getUsageForUser } from "@/lib/client-account-db";
import { PATCH_NOTES } from "@/lib/patch-notes";
import { PROJECT_COOKIE, adoptLegacyProducts } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";
import { cookies } from "next/headers";
```

- [ ] **Step 2: Renderizar o painel entre o cabeçalho e o `ProjectsBoard`**

Trocar:

```tsx
      <div className="mb-6">
        <Kicker>PROJETOS</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Projetos</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          {isAdmin(user)
            ? "Pastas de trabalho de todos os usuarios. Abra um projeto para trabalhar nele."
            : "Suas pastas de trabalho. Abra um projeto para importar e revisar produtos nele."}
        </p>
      </div>
      <ProjectsBoard
```

por:

```tsx
      <div className="mb-6">
        <Kicker>PROJETOS</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Projetos</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          {isAdmin(user)
            ? "Pastas de trabalho de todos os usuarios. Abra um projeto para trabalhar nele."
            : "Suas pastas de trabalho. Abra um projeto para importar e revisar produtos nele."}
        </p>
      </div>
      {!isCliente(user) && <PatchNotesPanel notes={PATCH_NOTES.slice(0, 5)} />}
      <ProjectsBoard
```

- [ ] **Step 3: Verificar compilação**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 4: Rodar o dev server e confirmar que a pagina carrega sem erro**

Run: `npm run dev` (em background) e depois `curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/projects` (ou abrir no navegador se estiver disponivel).
Expected: a pagina responde (nao trava/nao lanca excecao de render) - como a rota exige sessao, sem cookie valido o esperado e um redirect (302) pra `/login`, nao um erro 500. Se dispon vel testar logado, confirmar visualmente: usuario admin/operador VE o painel "Novidades" acima da lista de projetos; usuario com `role: "cliente"` NAO ve o painel. Se nao for possivel logar como os dois papeis nesta sessao, deixar essa checagem visual anotada pro Filipe confirmar depois do deploy.

- [ ] **Step 5: Commit**

```bash
git add app/projects/page.tsx
git commit -m "feat(patch-notes): mostra o painel de novidades em /projects (so interno)"
```

---

### Task 4: Convenção em `CLAUDE.md`

**Files:**
- Create: `CLAUDE.md` (raiz do repo - hoje nao existe)

**Interfaces:**
- Consumes: nenhuma.
- Produces: nenhuma (documentacao).

- [ ] **Step 1: Criar o arquivo**

```markdown
# Instruções para o Claude neste repositório

## Novidades pro usuário (`lib/patch-notes.ts`)

Sempre que uma feature nova e **visível ao usuário final** for implantada
(algo que ele nota usando o app - um botão novo, uma tela nova, uma mudança
de comportamento perceptível), adicione uma entrada no TOPO do array
`PATCH_NOTES` em `lib/patch-notes.ts`, no mesmo commit da feature. O painel
"Novidades" em `/projects` (só visível pra usuários internos, `role !==
"cliente"`) mostra as 5 entradas mais recentes desse arquivo.

**Não conta como "novidade pro usuário"**: bugfix interno, refactor, mudança
de infraestrutura, ajuste que só um desenvolvedor notaria. Esse tipo de
mudança continua só no `HANDOFF.md` (changelog técnico de sessão, não é
lido por usuário final).

Formato de cada entrada:

```ts
{
  date: "YYYY-MM-DD",   // data em que a feature foi implantada
  title: "...",          // curto, orientado ao usuário (não ao código)
  description: "..."     // 1-2 frases explicando o que mudou e por que importa pra ele
}
```
```

- [ ] **Step 2: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: convencao de manter lib/patch-notes.ts atualizado (CLAUDE.md)"
```
