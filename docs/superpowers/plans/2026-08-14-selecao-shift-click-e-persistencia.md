# Seleção por shift+clique e persistência — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Shift+clique estilo Bling/Excel/Gmail (marca um intervalo inteiro
entre o último clicado e o atual) em toda tela com checkbox de seleção
múltipla, com a seleção sobrevivendo a navegação/F5 enquanto a aba do
navegador ficar aberta.

**Architecture:** Dois utilitários pequenos e independentes de qualquer
formato de estado — `computeRangeIds`/`useShiftClickRange`
(`components/useShiftClickRange.ts`) calcula o intervalo, e
`loadSelectionIds`/`saveSelectionIds` (`lib/selection-storage.ts`) persiste
em `sessionStorage`. Nove telas (produtos, 4 tabelas de precificação, e 4
telas menores) passam a usar os dois utilitários, cada uma continuando a
guardar a própria seleção do jeito que já guarda hoje (`Set`, array,
`Record`, campo embutido no objeto) — nenhuma reescrita de lógica de
seleção existente.

**Tech Stack:** Next.js App Router (client components), React hooks,
TypeScript, Vitest, `sessionStorage`.

## Global Constraints

- Shift+clique aplica o **mesmo estado do clique atual** (marcado ou
  desmarcado) a todo o intervalo entre o "último clicado" e o item atual,
  na ordem em que os itens aparecem na tela naquele momento. "Último
  clicado" é sempre o item do clique mais recente (shift ou não).
- Se o "último clicado" não estiver mais na lista visível no momento do
  shift+clique (ex.: foi filtrado), o shift+clique se comporta como clique
  normal (só o item atual) — nunca quebra.
- Persistência via `sessionStorage`: sobrevive a navegação e F5 na mesma
  aba, some ao fechar a aba/navegador. Chave por tela + contexto (projeto
  e/ou rodada) quando fizer sentido, pra seleção de um contexto não
  aparecer marcada em outro.
- **3 das 9 telas ganham só o shift+clique, sem persistência via
  `sessionStorage`** — decisão tomada durante o planejamento, não estava
  assim na spec original, por um motivo técnico real em cada uma (detalhado
  na Task de cada uma): `ReferencePhotoPicker.tsx` e
  `SourcingBatchPanel.tsx` já persistem cada clique no servidor
  imediatamente (a seleção sobrevive a navegação por conta própria,
  duplicar em `sessionStorage` arriscaria mostrar um valor local
  desatualizado por cima do valor real do servidor); `EnrichMissingPanel.tsx`
  gera uma lista de propostas nova a cada análise (não existe "a mesma
  lista" pra restaurar depois de navegar — cada nova análise é um conjunto
  de dados diferente).
- Sem teste de componente `.tsx` dedicado pra nenhuma das 9 telas (mesma
  decisão de specs anteriores deste repo — sem infraestrutura de teste de
  componente React) — cobertura via `tsc --noEmit` e checagem manual no
  navegador em pelo menos uma tela de cada formato de estado.
- Hooks compartilhados ficam em `components/` (não existe pasta `hooks/`
  neste repo — convenção confirmada: `components/useDialogA11y.ts`,
  `components/products/useProductSelection.ts`).

---

### Task 1: `components/useShiftClickRange.ts` — cálculo do intervalo

**Files:**
- Create: `components/useShiftClickRange.ts`
- Test: `tests/shift-click-range.test.ts`

**Interfaces:**
- Consumes: nada novo.
- Produces: `computeRangeIds<T extends string>(lastClickedId: T | null,
  clickedId: T, orderedVisibleIds: T[]): T[]` (função pura, exportada,
  testada diretamente) e `useShiftClickRange<T extends string>(): {
  onCheckboxClick: (event: React.MouseEvent) => void; resolveRangeIds:
  (clickedId: T, orderedVisibleIds: T[]) => T[] }` (hook, usado por todas as
  Tasks 3-11).

- [ ] **Step 1: Escrever os testes que falham**

Crie `tests/shift-click-range.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { computeRangeIds } from "@/components/useShiftClickRange";

describe("computeRangeIds", () => {
  it("sem ultimo clicado -> so o id atual", () => {
    expect(computeRangeIds(null, "b", ["a", "b", "c"])).toEqual(["b"]);
  });

  it("intervalo pra frente (ultimo clicado antes do atual)", () => {
    expect(computeRangeIds("a", "c", ["a", "b", "c", "d"])).toEqual(["a", "b", "c"]);
  });

  it("intervalo pra tras (ultimo clicado depois do atual)", () => {
    expect(computeRangeIds("d", "b", ["a", "b", "c", "d"])).toEqual(["b", "c", "d"]);
  });

  it("ultimo clicado igual ao id atual -> so ele mesmo", () => {
    expect(computeRangeIds("b", "b", ["a", "b", "c"])).toEqual(["b"]);
  });

  it("ultimo clicado nao esta mais na lista visivel (ex.: filtrado) -> so o id atual", () => {
    expect(computeRangeIds("x", "b", ["a", "b", "c"])).toEqual(["b"]);
  });

  it("lista com um unico id", () => {
    expect(computeRangeIds("a", "a", ["a"])).toEqual(["a"]);
  });

  it("intervalo cobrindo a lista inteira", () => {
    expect(computeRangeIds("a", "d", ["a", "b", "c", "d"])).toEqual(["a", "b", "c", "d"]);
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falham**

Run: `npx vitest run tests/shift-click-range.test.ts`
Expected: FAIL — `Cannot find module '@/components/useShiftClickRange'`
(arquivo ainda não existe).

- [ ] **Step 3: Implementar**

Crie `components/useShiftClickRange.ts`:

```ts
"use client";

import React, { useRef } from "react";

// Funcao pura: dado o "ultimo clicado" e o id clicado agora, dentro da lista
// ordenada de ids visiveis na tela no momento do clique, devolve os ids do
// intervalo (inclusive, nas duas direcoes - clicar acima ou abaixo do
// ultimo). Sem "ultimo clicado" ainda, ou se ele nao esta mais na lista
// visivel (ex.: foi filtrado da tela), devolve so o id atual - nao da pra
// montar intervalo com uma ponta que sumiu.
export function computeRangeIds<T extends string>(
  lastClickedId: T | null,
  clickedId: T,
  orderedVisibleIds: T[]
): T[] {
  if (lastClickedId === null || !orderedVisibleIds.includes(lastClickedId)) {
    return [clickedId];
  }
  const from = orderedVisibleIds.indexOf(lastClickedId);
  const to = orderedVisibleIds.indexOf(clickedId);
  const [start, end] = from <= to ? [from, to] : [to, from];
  return orderedVisibleIds.slice(start, end + 1);
}

// Selecao por intervalo com shift+clique (Bling/Excel/Gmail): clique normal
// marca so aquele item e vira a nova referencia; shift+clique aplica o
// MESMO estado do clique atual a todo o intervalo entre a referencia
// anterior e o item atual. `onCheckboxClick` vai no onClick nativo do
// checkbox (dispara ANTES do onChange no mesmo clique, inclusive via
// teclado) so pra capturar se o shift estava pressionado; `resolveRangeIds`
// e chamado dentro do onChange existente de cada tela pra decidir se aplica
// a 1 id so ou ao intervalo inteiro.
export function useShiftClickRange<T extends string>() {
  const lastClickedRef = useRef<T | null>(null);
  const shiftHeldRef = useRef(false);

  function onCheckboxClick(event: React.MouseEvent) {
    shiftHeldRef.current = event.shiftKey;
  }

  function resolveRangeIds(clickedId: T, orderedVisibleIds: T[]): T[] {
    const ids = shiftHeldRef.current
      ? computeRangeIds(lastClickedRef.current, clickedId, orderedVisibleIds)
      : [clickedId];
    shiftHeldRef.current = false;
    lastClickedRef.current = clickedId;
    return ids;
  }

  return { onCheckboxClick, resolveRangeIds };
}
```

O `import React` (não só `{ useRef }`) é necessário aqui porque
`React.MouseEvent` é usado como tipo — mesmo padrão já usado em
`components/ui.tsx` (`React.ButtonHTMLAttributes`) e
`components/PricingDecisionTable.tsx` (`React.ChangeEvent`) neste repo.

- [ ] **Step 4: Rodar e confirmar que passam**

Run: `npx vitest run tests/shift-click-range.test.ts`
Expected: 7 testes passam.

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Commit**

```bash
git add components/useShiftClickRange.ts tests/shift-click-range.test.ts
git commit -m "feat(selecao): hook de selecao por intervalo com shift+clique"
```

---

### Task 2: `lib/selection-storage.ts` — persistência em sessionStorage

**Files:**
- Create: `lib/selection-storage.ts`
- Test: `tests/selection-storage.test.ts`

**Interfaces:**
- Consumes: nada novo.
- Produces: `loadSelectionIds(key: string): string[]` e
  `saveSelectionIds(key: string, ids: string[]): void`, usadas pelas Tasks
  3-8 (as 6 telas com persistência).

- [ ] **Step 1: Escrever os testes que falham**

Crie `tests/selection-storage.test.ts`:

```ts
// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";

beforeEach(() => {
  window.sessionStorage.clear();
});

describe("selection-storage", () => {
  it("salva e recupera a lista de ids", () => {
    saveSelectionIds("chave-teste", ["a", "b", "c"]);
    expect(loadSelectionIds("chave-teste")).toEqual(["a", "b", "c"]);
  });

  it("lista vazia remove a chave em vez de gravar '[]'", () => {
    saveSelectionIds("chave-teste", ["a"]);
    saveSelectionIds("chave-teste", []);
    expect(window.sessionStorage.getItem("chave-teste")).toBeNull();
    expect(loadSelectionIds("chave-teste")).toEqual([]);
  });

  it("chave inexistente devolve lista vazia", () => {
    expect(loadSelectionIds("nunca-usada")).toEqual([]);
  });

  it("JSON corrompido no sessionStorage nao quebra, devolve vazio", () => {
    window.sessionStorage.setItem("chave-teste", "{nao e json valido");
    expect(loadSelectionIds("chave-teste")).toEqual([]);
  });

  it("valor salvo que nao e um array devolve vazio", () => {
    window.sessionStorage.setItem("chave-teste", JSON.stringify({ nao: "e array" }));
    expect(loadSelectionIds("chave-teste")).toEqual([]);
  });

  it("filtra itens que nao sao string dentro do array salvo", () => {
    window.sessionStorage.setItem("chave-teste", JSON.stringify(["a", 123, null, "b"]));
    expect(loadSelectionIds("chave-teste")).toEqual(["a", "b"]);
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falham**

Run: `npx vitest run tests/selection-storage.test.ts`
Expected: FAIL — `Cannot find module '@/lib/selection-storage'` (arquivo
ainda não existe).

- [ ] **Step 3: Implementar**

Crie `lib/selection-storage.ts`:

```ts
// Persiste selecao de checkboxes (ids marcados) no sessionStorage do
// navegador - sobrevive a navegacao e F5 dentro da mesma aba, some ao
// fechar a aba/navegador. Funcao pura, sem dependencia de React; cada tela
// usa pra inicializar o proprio estado e salvar a cada mudanca.
export function loadSelectionIds(key: string): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function saveSelectionIds(key: string, ids: string[]): void {
  if (typeof window === "undefined") return;
  try {
    if (ids.length) window.sessionStorage.setItem(key, JSON.stringify(ids));
    else window.sessionStorage.removeItem(key);
  } catch {
    // sessionStorage pode falhar (aba anonima, quota) - selecao so nao
    // persiste, nao quebra a tela.
  }
}
```

- [ ] **Step 4: Rodar e confirmar que passam**

Run: `npx vitest run tests/selection-storage.test.ts`
Expected: 6 testes passam.

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Commit**

```bash
git add lib/selection-storage.ts tests/selection-storage.test.ts
git commit -m "feat(selecao): persistencia de selecao em sessionStorage"
```

---

### Task 3: Produtos — `useProductSelection` + `ProductsWorklist.tsx`

**Files:**
- Modify: `components/products/useProductSelection.ts`
- Modify: `components/products/ProductsWorklist.tsx`

**Interfaces:**
- Consumes: `useShiftClickRange` (Task 1), `loadSelectionIds`/
  `saveSelectionIds` (Task 2).
- Produces: `useProductSelection(storageKey: string)` — assinatura muda
  (antes não recebia parâmetro), ganha `setMany(ids: string[], checked:
  boolean)` no retorno. Só usada por `ProductsWorklist.tsx` (único
  consumidor hoje, confirmado por busca no repo).

- [ ] **Step 1: Atualizar `useProductSelection.ts`**

O arquivo atual (`components/products/useProductSelection.ts`) é:

```ts
"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

// Selecao em massa de produtos + exclusao dos selecionados.
// Logica extraida VERBATIM de components/dashboard/DashboardProductGrid.tsx
// (linhas 72, 89-96, 98-118, 494). Diferenca de contrato: a confirmacao NAO usa
// window.confirm — o hook chama opts.onConfirmNeeded(count, run) e o componente
// mostra o ConfirmDialog; ao confirmar, invoca run() para executar a exclusao.
export function useProductSelection(): {
  selectedIds: Set<string>;
  toggleSelect: (id: string) => void;
  setAll: (ids: string[], checked: boolean) => void;
  clear: () => void;
  deleteSelected: (opts: { onConfirmNeeded: (count: number, run: () => void) => void }) => Promise<void>;
  deleting: boolean;
} {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Corpo do onChange do checkbox "Selecionar todos" (linha 494 do grid).
  function setAll(ids: string[], checked: boolean) {
    setSelectedIds(checked ? new Set(ids) : new Set());
  }

  function clear() {
    setSelectedIds(new Set());
  }

  async function deleteSelected(opts: { onConfirmNeeded: (count: number, run: () => void) => void }) {
    const ids = [...selectedIds];
    if (!ids.length) return;
    opts.onConfirmNeeded(ids.length, () => {
      void (async () => {
        setDeleting(true);
        try {
          const res = await fetch("/api/curation/products/delete", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ ids })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao excluir.");
          setSelectedIds(new Set());
          router.refresh();
        } catch (error) {
          window.alert(error instanceof Error ? error.message : "Falha ao excluir.");
        } finally {
          setDeleting(false);
        }
      })();
    });
  }

  return { selectedIds, toggleSelect, setAll, clear, deleteSelected, deleting };
}
```

Substitua o arquivo inteiro por:

```ts
"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";

// Selecao em massa de produtos + exclusao dos selecionados.
// Logica extraida VERBATIM de components/dashboard/DashboardProductGrid.tsx
// (linhas 72, 89-96, 98-118, 494). Diferenca de contrato: a confirmacao NAO usa
// window.confirm — o hook chama opts.onConfirmNeeded(count, run) e o componente
// mostra o ConfirmDialog; ao confirmar, invoca run() para executar a exclusao.
// `storageKey` persiste a selecao no sessionStorage (sobrevive a navegar pra
// um produto e voltar, e a F5, enquanto a aba ficar aberta) - passar uma
// chave unica por projeto pra selecao de um projeto nao aparecer marcada
// em outro.
export function useProductSelection(storageKey: string): {
  selectedIds: Set<string>;
  toggleSelect: (id: string) => void;
  setMany: (ids: string[], checked: boolean) => void;
  setAll: (ids: string[], checked: boolean) => void;
  clear: () => void;
  deleteSelected: (opts: { onConfirmNeeded: (count: number, run: () => void) => void }) => Promise<void>;
  deleting: boolean;
} {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<Set<string>>(
    () => new Set(loadSelectionIds(storageKey))
  );
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    saveSelectionIds(storageKey, [...selectedIds]);
  }, [storageKey, selectedIds]);

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Aplica o MESMO estado (marcado/desmarcado) a varios ids de uma vez -
  // usado pelo shift+clique (seleciona um intervalo inteiro num so update,
  // em vez de um toggle por id).
  function setMany(ids: string[], checked: boolean) {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }

  // Corpo do onChange do checkbox "Selecionar todos" (linha 494 do grid).
  function setAll(ids: string[], checked: boolean) {
    setSelectedIds(checked ? new Set(ids) : new Set());
  }

  function clear() {
    setSelectedIds(new Set());
  }

  async function deleteSelected(opts: { onConfirmNeeded: (count: number, run: () => void) => void }) {
    const ids = [...selectedIds];
    if (!ids.length) return;
    opts.onConfirmNeeded(ids.length, () => {
      void (async () => {
        setDeleting(true);
        try {
          const res = await fetch("/api/curation/products/delete", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ ids })
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao excluir.");
          setSelectedIds(new Set());
          router.refresh();
        } catch (error) {
          window.alert(error instanceof Error ? error.message : "Falha ao excluir.");
        } finally {
          setDeleting(false);
        }
      })();
    });
  }

  return { selectedIds, toggleSelect, setMany, setAll, clear, deleteSelected, deleting };
}
```

- [ ] **Step 2: Wire no `ProductsWorklist.tsx`**

Confirme por `grep -n "useProductSelection" components/products/ProductsWorklist.tsx`
que este é o único outro arquivo que chama o hook (já confirmado durante o
planejamento).

A linha (perto do topo do componente, hoje):

```ts
  const selection = useProductSelection();
```

vira:

```ts
  const selection = useProductSelection(`automatruth:selecao:produtos:${projectId}`);
  const range = useShiftClickRange<string>();
```

Adicione o import no topo do arquivo, junto dos outros imports de
`@/components`:

```ts
import { useShiftClickRange } from "@/components/useShiftClickRange";
```

O checkbox de cada linha (dentro do `.map((product) => ...)` da tabela) hoje
é:

```tsx
                  <td className="px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Selecionar ${product.originalName}`}
                      checked={selectedIds.has(product.id)}
                      onChange={() => selection.toggleSelect(product.id)}
                    />
                  </td>
```

vira:

```tsx
                  <td className="px-3 py-3">
                    <input
                      type="checkbox"
                      aria-label={`Selecionar ${product.originalName}`}
                      checked={selectedIds.has(product.id)}
                      onClick={range.onCheckboxClick}
                      onChange={(e) => selection.setMany(range.resolveRangeIds(product.id, visible.map((p) => p.id)), e.target.checked)}
                    />
                  </td>
```

(o checkbox de cabeçalho "Selecionar todos" não muda — continua chamando
`selection.setAll`, shift+clique não se aplica a ele.)

- [ ] **Step 3: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 4: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos passam, sem regressão.

- [ ] **Step 5: Checagem manual no navegador**

Com `npm run dev`: abrir a tela de Produtos de um projeto com pelo menos 5
produtos. Clicar no checkbox do produto 1, depois shift+clique no checkbox
do produto 4 — confirmar que 1 a 4 ficam marcados. Shift+clique de novo no
produto 2 (desmarcando) — confirmar que desmarca 2 a 4 (o intervalo entre o
último clicado, que agora é o 4, e o 2), mantendo o 1 marcado. Abrir um
produto (clicar "Abrir"/nome) e voltar pra lista — confirmar que a seleção
anterior continua marcada. Dar F5 — confirmar que continua. Trocar de
projeto (se tiver mais de um) — confirmar que a seleção do projeto anterior
não aparece marcada no novo.

- [ ] **Step 6: Commit**

```bash
git add components/products/useProductSelection.ts components/products/ProductsWorklist.tsx
git commit -m "feat(selecao): shift+clique e persistencia na tela de produtos"
```

---

### Task 4: Precificação Mercado Livre — `PricingWorkspace.tsx`

**Files:**
- Modify: `components/pricing/PricingWorkspace.tsx`

**Interfaces:**
- Consumes: `useShiftClickRange` (Task 1), `loadSelectionIds`/
  `saveSelectionIds` (Task 2).
- Produces: nada consumido por outra task desta leva.

Sem teste automatizado dedicado (ver Global Constraints) — verificação por
`tsc --noEmit` e checagem manual.

- [ ] **Step 1: Adicionar os imports**

No topo de `components/pricing/PricingWorkspace.tsx`, junto dos outros
imports:

```ts
import { useShiftClickRange } from "@/components/useShiftClickRange";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";
```

O arquivo hoje importa de `"react"` só nomeado
(`import { useCallback, useEffect, useMemo, useRef, useState } from "react";`)
— o `onCheckboxClick` novo (Step 4) usa o tipo `React.MouseEvent`, que
precisa do import default de `React`. Troque essa linha por:

```ts
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
```

(mesmo padrão já usado em `components/PricingDecisionTable.tsx` e
`components/ui.tsx` neste repo.)

- [ ] **Step 2: Chave de armazenamento + inicialização + persistência**

O trecho atual (dentro do componente principal, `PricingWorkspace`):

```ts
  const [approvals, setApprovals] = useState<Record<string, MarketplaceApproval>>(
    () => approvalsFromResults(results)
  );
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<Set<string>>(
    () => new Set()
  );
```

vira:

```ts
  const [approvals, setApprovals] = useState<Record<string, MarketplaceApproval>>(
    () => approvalsFromResults(results)
  );
  const selectionStorageKey = `automatruth:selecao:precificacao-ml:${projectId}:${runId}`;
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<Set<string>>(
    () => new Set(loadSelectionIds(selectionStorageKey))
  );
  const range = useShiftClickRange<string>();
```

Logo depois da declaração de `approvalContext` (linha `const approvalContext
= \`${projectId}:${runId}\`;`, alguns passos abaixo no mesmo componente),
adicione o efeito de persistência:

```ts
  useEffect(() => {
    saveSelectionIds(selectionStorageKey, [...selectedApprovalIds]);
  }, [selectionStorageKey, selectedApprovalIds]);
```

(`useEffect` já está importado no arquivo — confirme com
`grep -n "^import.*useEffect" components/pricing/PricingWorkspace.tsx`; se
não estiver na lista de imports do React, adicione.)

- [ ] **Step 3: Aplicar o intervalo no toggle + passar `onCheckboxClick` pra linha**

O trecho onde a lista é renderizada e `onToggleSelection` é definido hoje:

```tsx
                selectedApprovalIds={selectedApprovalIds}
                onToggleSelection={(approval) => {
                  setSelectedApprovalIds((current) => {
                    const next = new Set(current);
                    if (next.has(approval.id)) next.delete(approval.id);
                    else next.add(approval.id);
                    return next;
                  });
                }}
```

vira (aplica o intervalo devolvido por `range.resolveRangeIds`, na "lista
ordenada" = os ids de aprovação dos resultados visíveis, na mesma ordem
exibida):

```tsx
                selectedApprovalIds={selectedApprovalIds}
                onCheckboxClick={range.onCheckboxClick}
                onToggleSelection={(approval) => {
                  const checked = !selectedApprovalIds.has(approval.id);
                  const orderedApprovalIds = visibleResults
                    .map((r) => approvals[r.id]?.id)
                    .filter((id): id is string => Boolean(id));
                  const ids = range.resolveRangeIds(approval.id, orderedApprovalIds);
                  setSelectedApprovalIds((current) => {
                    const next = new Set(current);
                    for (const id of ids) {
                      if (checked) next.add(id);
                      else next.delete(id);
                    }
                    return next;
                  });
                }}
```

- [ ] **Step 4: Passar `onCheckboxClick` pro checkbox dentro de `WorkspaceRow`**

A assinatura de `WorkspaceRow` (função interna do mesmo arquivo) ganha o
prop novo. O trecho atual:

```ts
function WorkspaceRow({
  result,
  zebra,
  approval,
  candidate,
  action,
  error,
  competitorSet,
  selectedApprovalIds,
  onToggleSelection,
  onApprove,
  onRevoke,
  onResultUpdated,
  onCompetitorSetChange,
  onApprovalCandidate,
  onReviewCompetitors
}: {
  result: PricingWorkspaceResult;
  zebra: boolean;
  approval: MarketplaceApproval | undefined;
  candidate: MlApprovalCandidate | null;
  action: ApprovalAction | undefined;
  error: string | undefined;
  competitorSet: PricingCompetitorSetData;
  selectedApprovalIds: Set<string>;
  onToggleSelection: (approval: MarketplaceApproval) => void;
  onApprove: () => void;
  onRevoke: () => void;
  onResultUpdated: (next: PricingWorkspaceResult) => void;
  onCompetitorSetChange: (next: PricingCompetitorSetData) => void;
  onApprovalCandidate: (candidate: MlApprovalCandidate) => void;
  onReviewCompetitors: () => void;
}) {
```

vira:

```ts
function WorkspaceRow({
  result,
  zebra,
  approval,
  candidate,
  action,
  error,
  competitorSet,
  selectedApprovalIds,
  onCheckboxClick,
  onToggleSelection,
  onApprove,
  onRevoke,
  onResultUpdated,
  onCompetitorSetChange,
  onApprovalCandidate,
  onReviewCompetitors
}: {
  result: PricingWorkspaceResult;
  zebra: boolean;
  approval: MarketplaceApproval | undefined;
  candidate: MlApprovalCandidate | null;
  action: ApprovalAction | undefined;
  error: string | undefined;
  competitorSet: PricingCompetitorSetData;
  selectedApprovalIds: Set<string>;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggleSelection: (approval: MarketplaceApproval) => void;
  onApprove: () => void;
  onRevoke: () => void;
  onResultUpdated: (next: PricingWorkspaceResult) => void;
  onCompetitorSetChange: (next: PricingCompetitorSetData) => void;
  onApprovalCandidate: (candidate: MlApprovalCandidate) => void;
  onReviewCompetitors: () => void;
}) {
```

E o checkbox dentro do mesmo `WorkspaceRow`, hoje:

```tsx
        <Cell>
          <input
            type="checkbox"
            aria-label={`Selecionar aprovação de ${result.productName}`}
            checked={selected}
            disabled={!selectable}
            onChange={() => approval && onToggleSelection(approval)}
          />
        </Cell>
```

vira:

```tsx
        <Cell>
          <input
            type="checkbox"
            aria-label={`Selecionar aprovação de ${result.productName}`}
            checked={selected}
            disabled={!selectable}
            onClick={onCheckboxClick}
            onChange={() => approval && onToggleSelection(approval)}
          />
        </Cell>
```

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos passam, sem regressão.

- [ ] **Step 7: Checagem manual no navegador**

Numa rodada de precificação Mercado Livre com pelo menos 3 produtos
aprovados: clicar no checkbox do 1º, shift+clique no 3º — confirma que os 3
ficam marcados. Navegar pra outra aba do app e voltar (ou F5) — seleção
continua.

- [ ] **Step 8: Commit**

```bash
git add components/pricing/PricingWorkspace.tsx
git commit -m "feat(selecao): shift+clique e persistencia na precificacao Mercado Livre"
```

---

### Task 5: `PricingDecisionTable.tsx`

**Files:**
- Modify: `components/PricingDecisionTable.tsx`

**Interfaces:**
- Consumes: `useShiftClickRange` (Task 1), `loadSelectionIds`/
  `saveSelectionIds` (Task 2).
- Produces: nada consumido por outra task desta leva.

Sem teste automatizado dedicado (ver Global Constraints).

- [ ] **Step 1: Adicionar os imports**

No topo de `components/PricingDecisionTable.tsx`:

```ts
import { useShiftClickRange } from "@/components/useShiftClickRange";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";
```

- [ ] **Step 2: Chave de armazenamento + inicialização + persistência**

O trecho atual:

```ts
  const approvalContext = `${projectId ?? ""}:${runId ?? ""}`;
  const approvalContextRef = useRef(approvalContext);
  approvalContextRef.current = approvalContext;
  const approvalOperationsRef = useRef(new Map<string, {
    token: number;
    controller: AbortController;
  }>());
  const approvalTokenRef = useRef(0);
  const [approvals, setApprovals] = useState<Record<string, MarketplaceApproval>>(
    () => mlApprovalsFromResults(results)
  );
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<Set<string>>(
    () => new Set()
  );
```

vira:

```ts
  const approvalContext = `${projectId ?? ""}:${runId ?? ""}`;
  const approvalContextRef = useRef(approvalContext);
  approvalContextRef.current = approvalContext;
  const approvalOperationsRef = useRef(new Map<string, {
    token: number;
    controller: AbortController;
  }>());
  const approvalTokenRef = useRef(0);
  const [approvals, setApprovals] = useState<Record<string, MarketplaceApproval>>(
    () => mlApprovalsFromResults(results)
  );
  const selectionStorageKey = `automatruth:selecao:precificacao-decisao:${approvalContext}`;
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<Set<string>>(
    () => new Set(loadSelectionIds(selectionStorageKey))
  );
  const range = useShiftClickRange<string>();

  useEffect(() => {
    saveSelectionIds(selectionStorageKey, [...selectedApprovalIds]);
  }, [selectionStorageKey, selectedApprovalIds]);
```

(`useEffect` já importado no arquivo — confirme com
`grep -n "^import.*useEffect" components/PricingDecisionTable.tsx`.)

- [ ] **Step 3: Aplicar o intervalo no checkbox (inline, sem componente filho)**

O checkbox neste arquivo já é renderizado direto dentro do `.map((result) =>
...)`, sem componente filho separado. O trecho atual:

```tsx
          {results.map((result) => {
            const approval = approvals[result.id];
            const approved = approval?.status === "approved";
            const selectable = approved;
            const selected = Boolean(
              selectable && selectedApprovalIds.has(approval.id)
            );
            const action = approvalActions[result.id];
            const approvalCandidate =
              simulationApprovals[result.id] ??
              recommendedApprovalCandidate(result);
            return (
              <div
                key={result.id}
                className="flex flex-wrap items-center gap-3 px-4 py-3"
              >
                <input
                  type="checkbox"
                  aria-label={`Selecionar aprovação de ${result.productName}`}
                  checked={selected}
                  disabled={!selectable}
                  onChange={() => {
                    if (!approval || approval.status !== "approved") return;
                    setSelectedApprovalIds((current) => {
                      const next = new Set(current);
                      if (next.has(approval.id)) next.delete(approval.id);
                      else next.add(approval.id);
                      return next;
                    });
                  }}
                />
```

vira:

```tsx
          {results.map((result) => {
            const approval = approvals[result.id];
            const approved = approval?.status === "approved";
            const selectable = approved;
            const selected = Boolean(
              selectable && selectedApprovalIds.has(approval.id)
            );
            const action = approvalActions[result.id];
            const approvalCandidate =
              simulationApprovals[result.id] ??
              recommendedApprovalCandidate(result);
            return (
              <div
                key={result.id}
                className="flex flex-wrap items-center gap-3 px-4 py-3"
              >
                <input
                  type="checkbox"
                  aria-label={`Selecionar aprovação de ${result.productName}`}
                  checked={selected}
                  disabled={!selectable}
                  onClick={range.onCheckboxClick}
                  onChange={() => {
                    if (!approval || approval.status !== "approved") return;
                    const checked = !selectedApprovalIds.has(approval.id);
                    const orderedApprovalIds = results
                      .map((r) => (approvals[r.id]?.status === "approved" ? approvals[r.id].id : null))
                      .filter((id): id is string => Boolean(id));
                    const ids = range.resolveRangeIds(approval.id, orderedApprovalIds);
                    setSelectedApprovalIds((current) => {
                      const next = new Set(current);
                      for (const id of ids) {
                        if (checked) next.add(id);
                        else next.delete(id);
                      }
                      return next;
                    });
                  }}
                />
```

- [ ] **Step 4: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 5: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos passam, sem regressão.

- [ ] **Step 6: Checagem manual no navegador**

Na tela que renderiza `PricingDecisionTable` com pelo menos 3 aprovações:
mesma checagem de shift+clique + persistência da Task 4.

- [ ] **Step 7: Commit**

```bash
git add components/PricingDecisionTable.tsx
git commit -m "feat(selecao): shift+clique e persistencia em PricingDecisionTable"
```

---

### Task 6: `ShopeePricingTable.tsx`

**Files:**
- Modify: `components/ShopeePricingTable.tsx`

**Interfaces:**
- Consumes: `useShiftClickRange` (Task 1), `loadSelectionIds`/
  `saveSelectionIds` (Task 2).
- Produces: nada consumido por outra task desta leva.

Sem teste automatizado dedicado (ver Global Constraints).

- [ ] **Step 1: Adicionar os imports**

No topo de `components/ShopeePricingTable.tsx`:

```ts
import { useShiftClickRange } from "@/components/useShiftClickRange";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";
```

O arquivo hoje importa de `"react"` só nomeado
(`import { useEffect, useMemo, useRef, useState } from "react";`) — o
`onCheckboxClick` novo (Step 4) usa o tipo `React.MouseEvent`, que precisa
do import default de `React`. Troque essa linha por:

```ts
import React, { useEffect, useMemo, useRef, useState } from "react";
```

- [ ] **Step 2: Chave de armazenamento + inicialização + persistência**

O trecho atual:

```ts
  const contextKey = `${projectId}:${runId}`;
  const contextRef = useRef(contextKey);
  contextRef.current = contextKey;
  const operationsRef = useRef(new Map<string, ActiveOperation>());
  const operationTokenRef = useRef(0);
  const [editedPrices, setEditedPrices] = useState<Record<string, string>>({});
  const [editedCosts, setEditedCosts] = useState<Record<string, string>>({});
  const [approvals, setApprovals] = useState<Record<string, ShopeeApproval>>(
    () => approvalsFromResults(results)
  );
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<Set<string>>(
    () => new Set()
  );
```

vira:

```ts
  const contextKey = `${projectId}:${runId}`;
  const contextRef = useRef(contextKey);
  contextRef.current = contextKey;
  const operationsRef = useRef(new Map<string, ActiveOperation>());
  const operationTokenRef = useRef(0);
  const [editedPrices, setEditedPrices] = useState<Record<string, string>>({});
  const [editedCosts, setEditedCosts] = useState<Record<string, string>>({});
  const [approvals, setApprovals] = useState<Record<string, ShopeeApproval>>(
    () => approvalsFromResults(results)
  );
  const selectionStorageKey = `automatruth:selecao:precificacao-shopee:${contextKey}`;
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<Set<string>>(
    () => new Set(loadSelectionIds(selectionStorageKey))
  );
  const range = useShiftClickRange<string>();

  useEffect(() => {
    saveSelectionIds(selectionStorageKey, [...selectedApprovalIds]);
  }, [selectionStorageKey, selectedApprovalIds]);
```

(`useEffect` já importado — confirme com `grep -n "^import.*useEffect"
components/ShopeePricingTable.tsx`.)

- [ ] **Step 3: Aplicar o intervalo em `toggleSelection`**

A função atual:

```ts
  function toggleSelection(approval: ShopeeApproval) {
    if (approval.status !== "approved") return;
    setSelectedApprovalIds((current) => {
      const next = new Set(current);
      if (next.has(approval.id)) next.delete(approval.id);
      else next.add(approval.id);
      return next;
    });
  }
```

vira:

```ts
  function toggleSelection(approval: ShopeeApproval) {
    if (approval.status !== "approved") return;
    const checked = !selectedApprovalIds.has(approval.id);
    const orderedApprovalIds = results
      .map((r) => (approvals[r.id]?.status === "approved" ? approvals[r.id].id : null))
      .filter((id): id is string => Boolean(id));
    const ids = range.resolveRangeIds(approval.id, orderedApprovalIds);
    setSelectedApprovalIds((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }
```

- [ ] **Step 4: Passar `onCheckboxClick` pra `ShopeeRow` + wire no checkbox**

Onde `ShopeeRow` é renderizada (dentro de `results.map((result, index) =>
...)`), o trecho atual:

```tsx
                onApprove={() => void approve(result)}
                onRevoke={(approval) => void revoke(result.id, approval)}
                onToggleSelection={toggleSelection}
              />
```

vira:

```tsx
                onApprove={() => void approve(result)}
                onRevoke={(approval) => void revoke(result.id, approval)}
                onCheckboxClick={range.onCheckboxClick}
                onToggleSelection={toggleSelection}
              />
```

A assinatura de `ShopeeRow` ganha o prop novo. O trecho atual:

```ts
function ShopeeRow({
  result,
  sellerType,
  editedPrice,
  editedCost,
  approval,
  sellerTypeMismatch,
  selectedApprovalIds,
  zebra,
  action,
  error,
  onEdit,
  onEditCost,
  onCommitCost,
  onApprove,
  onRevoke,
  onToggleSelection
}: {
  result: ShopeePricingTableResult;
  sellerType: ShopeeSellerType;
  editedPrice: string | undefined;
  editedCost: string | undefined;
  approval: ShopeeApproval | undefined;
  sellerTypeMismatch: boolean;
  selectedApprovalIds: Set<string>;
  zebra: boolean;
  action: ApprovalAction | undefined;
  error: string | undefined;
  onEdit: (value: string) => void;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  onApprove: () => void;
  onRevoke: (approval: ShopeeApproval) => void;
  onToggleSelection: (approval: ShopeeApproval) => void;
}) {
```

vira:

```ts
function ShopeeRow({
  result,
  sellerType,
  editedPrice,
  editedCost,
  approval,
  sellerTypeMismatch,
  selectedApprovalIds,
  zebra,
  action,
  error,
  onEdit,
  onEditCost,
  onCommitCost,
  onApprove,
  onRevoke,
  onCheckboxClick,
  onToggleSelection
}: {
  result: ShopeePricingTableResult;
  sellerType: ShopeeSellerType;
  editedPrice: string | undefined;
  editedCost: string | undefined;
  approval: ShopeeApproval | undefined;
  sellerTypeMismatch: boolean;
  selectedApprovalIds: Set<string>;
  zebra: boolean;
  action: ApprovalAction | undefined;
  error: string | undefined;
  onEdit: (value: string) => void;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  onApprove: () => void;
  onRevoke: (approval: ShopeeApproval) => void;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggleSelection: (approval: ShopeeApproval) => void;
}) {
```

E o checkbox dentro de `ShopeeRow`, hoje:

```tsx
        <input
          type="checkbox"
          aria-label={`Selecionar aprovação de ${result.productName}`}
          checked={selected}
          disabled={!selectable}
          onChange={() => approval && onToggleSelection(approval)}
        />
```

vira:

```tsx
        <input
          type="checkbox"
          aria-label={`Selecionar aprovação de ${result.productName}`}
          checked={selected}
          disabled={!selectable}
          onClick={onCheckboxClick}
          onChange={() => approval && onToggleSelection(approval)}
        />
```

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos passam, sem regressão.

- [ ] **Step 7: Checagem manual no navegador**

Na tela de precificação Shopee com pelo menos 3 aprovações: mesma checagem
de shift+clique + persistência da Task 4.

- [ ] **Step 8: Commit**

```bash
git add components/ShopeePricingTable.tsx
git commit -m "feat(selecao): shift+clique e persistencia na precificacao Shopee"
```

---

### Task 7: `TikTokPricingTable.tsx`

**Files:**
- Modify: `components/TikTokPricingTable.tsx`

**Interfaces:**
- Consumes: `useShiftClickRange` (Task 1), `loadSelectionIds`/
  `saveSelectionIds` (Task 2).
- Produces: nada consumido por outra task desta leva.

Sem teste automatizado dedicado (ver Global Constraints).

- [ ] **Step 1: Adicionar os imports**

No topo de `components/TikTokPricingTable.tsx`:

```ts
import { useShiftClickRange } from "@/components/useShiftClickRange";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";
```

O arquivo hoje importa de `"react"` só nomeado
(`import { useEffect, useMemo, useRef, useState } from "react";`) — o
`onCheckboxClick` novo (Step 4) usa o tipo `React.MouseEvent`, que precisa
do import default de `React`. Troque essa linha por:

```ts
import React, { useEffect, useMemo, useRef, useState } from "react";
```

- [ ] **Step 2: Chave de armazenamento + inicialização + persistência**

O trecho atual:

```ts
  const [approvals, setApprovals] = useState<Record<string, TikTokApproval>>(
    () => approvalsFromResults(results)
  );
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<Set<string>>(
    () => new Set()
  );
```

vira:

```ts
  const [approvals, setApprovals] = useState<Record<string, TikTokApproval>>(
    () => approvalsFromResults(results)
  );
  const selectionStorageKey = `automatruth:selecao:precificacao-tiktok:${contextKey}`;
  const [selectedApprovalIds, setSelectedApprovalIds] = useState<Set<string>>(
    () => new Set(loadSelectionIds(selectionStorageKey))
  );
  const range = useShiftClickRange<string>();

  useEffect(() => {
    saveSelectionIds(selectionStorageKey, [...selectedApprovalIds]);
  }, [selectionStorageKey, selectedApprovalIds]);
```

(`contextKey` já existe no arquivo, declarado antes deste trecho como
`const contextKey = \`${projectId}:${runId}\`;` — confirme com `grep -n
"contextKey" components/TikTokPricingTable.tsx` que a declaração vem ANTES
do bloco acima; `useEffect` também já importado — confirme com `grep -n
"^import.*useEffect" components/TikTokPricingTable.tsx`.)

- [ ] **Step 3: Aplicar o intervalo em `toggleSelection`**

A função atual:

```ts
  function toggleSelection(approval: TikTokApproval) {
    if (approval.status !== "approved") return;
    setSelectedApprovalIds((current) => {
      const next = new Set(current);
      if (next.has(approval.id)) next.delete(approval.id);
      else next.add(approval.id);
      return next;
    });
  }
```

vira:

```ts
  function toggleSelection(approval: TikTokApproval) {
    if (approval.status !== "approved") return;
    const checked = !selectedApprovalIds.has(approval.id);
    const orderedApprovalIds = results
      .map((r) => (approvals[r.id]?.status === "approved" ? approvals[r.id].id : null))
      .filter((id): id is string => Boolean(id));
    const ids = range.resolveRangeIds(approval.id, orderedApprovalIds);
    setSelectedApprovalIds((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  }
```

- [ ] **Step 4: Passar `onCheckboxClick` pra `TikTokRow` + wire no checkbox**

Onde `TikTokRow` é renderizada, o trecho atual:

```tsx
                onApprove={() => void approve(result)}
                onRevoke={(approval) => void revoke(result.id, approval)}
                onToggleSelection={toggleSelection}
              />
```

vira:

```tsx
                onApprove={() => void approve(result)}
                onRevoke={(approval) => void revoke(result.id, approval)}
                onCheckboxClick={range.onCheckboxClick}
                onToggleSelection={toggleSelection}
              />
```

A assinatura de `TikTokRow` ganha o prop novo. O trecho atual:

```ts
function TikTokRow({
  result,
  editedPrice,
  editedCost,
  approval,
  selectedApprovalIds,
  affiliateBps,
  zebra,
  action,
  error,
  onEdit,
  onEditCost,
  onCommitCost,
  onApprove,
  onRevoke,
  onToggleSelection
}: {
  result: TikTokPricingTableResult;
  editedPrice: string | undefined;
  editedCost: string | undefined;
  approval: TikTokApproval | undefined;
  selectedApprovalIds: Set<string>;
  affiliateBps: number;
  zebra: boolean;
  action: ApprovalAction | undefined;
  error: string | undefined;
  onEdit: (value: string) => void;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  onApprove: () => void;
  onRevoke: (approval: TikTokApproval) => void;
  onToggleSelection: (approval: TikTokApproval) => void;
}) {
```

vira:

```ts
function TikTokRow({
  result,
  editedPrice,
  editedCost,
  approval,
  selectedApprovalIds,
  affiliateBps,
  zebra,
  action,
  error,
  onEdit,
  onEditCost,
  onCommitCost,
  onApprove,
  onRevoke,
  onCheckboxClick,
  onToggleSelection
}: {
  result: TikTokPricingTableResult;
  editedPrice: string | undefined;
  editedCost: string | undefined;
  approval: TikTokApproval | undefined;
  selectedApprovalIds: Set<string>;
  affiliateBps: number;
  zebra: boolean;
  action: ApprovalAction | undefined;
  error: string | undefined;
  onEdit: (value: string) => void;
  onEditCost: (value: string) => void;
  onCommitCost: () => void;
  onApprove: () => void;
  onRevoke: (approval: TikTokApproval) => void;
  onCheckboxClick: (event: React.MouseEvent) => void;
  onToggleSelection: (approval: TikTokApproval) => void;
}) {
```

E o checkbox dentro de `TikTokRow`, hoje:

```tsx
        <input
          type="checkbox"
          aria-label={`Selecionar aprovação de ${result.productName}`}
          checked={selected}
          disabled={!selectable}
          onChange={() => approval && onToggleSelection(approval)}
        />
```

vira:

```tsx
        <input
          type="checkbox"
          aria-label={`Selecionar aprovação de ${result.productName}`}
          checked={selected}
          disabled={!selectable}
          onClick={onCheckboxClick}
          onChange={() => approval && onToggleSelection(approval)}
        />
```

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos passam, sem regressão.

- [ ] **Step 7: Checagem manual no navegador**

Na tela de precificação TikTok Shop com pelo menos 3 aprovações: mesma
checagem de shift+clique + persistência da Task 4.

- [ ] **Step 8: Commit**

```bash
git add components/TikTokPricingTable.tsx
git commit -m "feat(selecao): shift+clique e persistencia na precificacao TikTok Shop"
```

---

### Task 8: `PricingCompetitorReview.tsx`

**Files:**
- Modify: `components/PricingCompetitorReview.tsx`

**Interfaces:**
- Consumes: `useShiftClickRange` (Task 1), `loadSelectionIds`/
  `saveSelectionIds` (Task 2).
- Produces: nada consumido por outra task desta leva.

Sem teste automatizado dedicado (ver Global Constraints).

- [ ] **Step 1: Adicionar os imports**

No topo de `components/PricingCompetitorReview.tsx`:

```ts
import { useShiftClickRange } from "@/components/useShiftClickRange";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";
```

(o arquivo já importa `useMemo, useState` de `"react"` — adicione
`useEffect` a essa mesma linha de import.)

- [ ] **Step 2: Chave de armazenamento + inicialização + persistência**

O trecho atual:

```ts
  const defaultSelected = useMemo(() => competitors.filter((item) => item.isValidForPricing && !item.suspectReason).map((item) => item.id), [competitors]);
  const nonSuspect = useMemo(() => competitors.filter((item) => !item.suspectReason).map((item) => item.id), [competitors]);
  const pending = useMemo(() => competitors.filter((item) => item.reviewStatus === "pending").map((item) => item.id), [competitors]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(defaultSelected));
```

vira (se já existir seleção salva pra este `productResultId`, usa ela;
senão cai no padrão de sempre — concorrentes válidos e não suspeitos):

```ts
  const defaultSelected = useMemo(() => competitors.filter((item) => item.isValidForPricing && !item.suspectReason).map((item) => item.id), [competitors]);
  const nonSuspect = useMemo(() => competitors.filter((item) => !item.suspectReason).map((item) => item.id), [competitors]);
  const pending = useMemo(() => competitors.filter((item) => item.reviewStatus === "pending").map((item) => item.id), [competitors]);
  const selectionStorageKey = `automatruth:selecao:concorrentes:${productResultId}`;
  const [selected, setSelected] = useState<Set<string>>(() => {
    const stored = loadSelectionIds(selectionStorageKey);
    return new Set(stored.length ? stored : defaultSelected);
  });
  const range = useShiftClickRange<string>();

  useEffect(() => {
    saveSelectionIds(selectionStorageKey, [...selected]);
  }, [selectionStorageKey, selected]);
```

- [ ] **Step 3: Aplicar o intervalo em `toggle`**

A função atual:

```ts
  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
```

vira:

```ts
  function toggle(id: string) {
    const checked = !selected.has(id);
    const ids = range.resolveRangeIds(id, competitors.map((item) => item.id));
    setSelected((prev) => {
      const next = new Set(prev);
      for (const rangeId of ids) {
        if (checked) next.add(rangeId);
        else next.delete(rangeId);
      }
      return next;
    });
  }
```

- [ ] **Step 4: Wire no checkbox**

O checkbox atual:

```tsx
                <input type="checkbox" checked={checked} onChange={() => toggle(competitor.id)} className="mt-6 h-4 w-4" />
```

vira:

```tsx
                <input type="checkbox" checked={checked} onClick={range.onCheckboxClick} onChange={() => toggle(competitor.id)} className="mt-6 h-4 w-4" />
```

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos passam, sem regressão.

- [ ] **Step 7: Checagem manual no navegador**

Abrir a revisão de concorrentes de um produto com pelo menos 3 concorrentes
listados: shift+clique entre o 1º e o 3º marca/desmarca os 3.

- [ ] **Step 8: Commit**

```bash
git add components/PricingCompetitorReview.tsx
git commit -m "feat(selecao): shift+clique e persistencia na revisao de concorrentes"
```

---

### Task 9: `ReferencePhotoPicker.tsx` — só shift+clique (sem persistência)

**Files:**
- Modify: `components/ReferencePhotoPicker.tsx`

**Interfaces:**
- Consumes: `computeRangeIds` (função pura da Task 1 — **não** o hook
  `useShiftClickRange`, ver Step 2 pra entender por quê). **Não** usa
  `lib/selection-storage.ts` — ver justificativa abaixo e nas Global
  Constraints.
- Produces: nada consumido por outra task desta leva.

**Por que sem `sessionStorage` aqui**: `toggle()` já chama `save(next)` a
cada clique, que grava direto em `ProductReview.referencePhotoUrls` no
servidor (`POST /api/products/[id]/reference-photos`). A seleção já
sobrevive a navegação por conta própria (a página busca `initialSelected`
do banco a cada carregamento) — duplicar em `sessionStorage` arriscaria
mostrar um valor local desatualizado por cima do valor real assim que o
componente montasse de novo.

Sem teste automatizado dedicado (ver Global Constraints).

- [ ] **Step 1: Adicionar os imports**

No topo de `components/ReferencePhotoPicker.tsx`:

```ts
import { computeRangeIds } from "@/components/useShiftClickRange";
```

O arquivo hoje importa de `"react"` só nomeado
(`import { useState } from "react";`) — o Step 2 usa `useRef` (novo) e o
tipo `React.MouseEvent` no parâmetro de `toggle`, que precisa do import
default de `React`. Troque essa linha por:

```ts
import React, { useRef, useState } from "react";
```

- [ ] **Step 2: Rastrear o "último clicado" localmente + aplicar o intervalo em `toggle`**

Note que aqui cada foto é um `<button onClick={() => toggle(url)}>`, não um
`<input type="checkbox">`. `useShiftClickRange`/`resolveRangeIds` (Task 1)
foi desenhado especificamente pro truque `onClick`-antes-do-`onChange` do
checkbox (`onCheckboxClick` marca "shift estava pressionado" num ref
interno, e só então `resolveRangeIds` decide se monta o intervalo) — um
`<button>` não tem esse problema, o único `onClick` já chega com
`event.shiftKey` disponível na hora. Usar `resolveRangeIds` aqui NÃO
funcionaria (o ref interno do hook nunca seria marcado, já que não existe
`onCheckboxClick` pra chamar). Em vez disso, importe só a função pura
`computeRangeIds` (também exportada por `components/useShiftClickRange.ts`
na Task 1) e rastreie o "último clicado" com um `useRef` local.

O trecho atual:

```ts
export function ReferencePhotoPicker({
  productId,
  photos,
  initialSelected
}: {
  productId: string;
  photos: string[];
  initialSelected: string[];
}) {
  const [selected, setSelected] = useState<string[]>(() => {
    const subset = initialSelected.filter((url) => photos.includes(url));
    return subset.length ? subset : photos; // vazio = todas
  });
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  async function save(next: string[]) {
    setStatus("saving");
    try {
      // Todas selecionadas => limpa a selecao (= usar todas). Subconjunto => salva.
      const urls = next.length === photos.length ? [] : next;
      const res = await fetch(`/api/products/${productId}/reference-photos`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ urls })
      });
      if (!res.ok) throw new Error();
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  function toggle(url: string) {
    const isSelected = selected.includes(url);
    let next: string[];
    if (isSelected) {
      if (selected.length <= 1) return; // mantem ao menos 1 foto
      next = selected.filter((u) => u !== url);
    } else {
      next = photos.filter((u) => selected.includes(u) || u === url); // mantem a ordem original
    }
    setSelected(next);
    save(next);
  }
```

vira:

```ts
export function ReferencePhotoPicker({
  productId,
  photos,
  initialSelected
}: {
  productId: string;
  photos: string[];
  initialSelected: string[];
}) {
  const [selected, setSelected] = useState<string[]>(() => {
    const subset = initialSelected.filter((url) => photos.includes(url));
    return subset.length ? subset : photos; // vazio = todas
  });
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const lastClickedRef = useRef<string | null>(null);

  async function save(next: string[]) {
    setStatus("saving");
    try {
      // Todas selecionadas => limpa a selecao (= usar todas). Subconjunto => salva.
      const urls = next.length === photos.length ? [] : next;
      const res = await fetch(`/api/products/${productId}/reference-photos`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ urls })
      });
      if (!res.ok) throw new Error();
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  function toggle(url: string, event: React.MouseEvent) {
    const checked = !selected.includes(url);
    const ids = event.shiftKey ? computeRangeIds(lastClickedRef.current, url, photos) : [url];
    lastClickedRef.current = url;
    let next: string[];
    if (checked) {
      next = photos.filter((u) => selected.includes(u) || ids.includes(u)); // mantem a ordem original
    } else {
      const remaining = selected.filter((u) => !ids.includes(u));
      if (remaining.length === 0) return; // mantem ao menos 1 foto - nao aplica o intervalo se zerar tudo
      next = remaining;
    }
    setSelected(next);
    save(next);
  }
```

- [ ] **Step 3: Wire no botão de cada foto**

O trecho atual:

```tsx
            <button
              type="button"
              key={url}
              onClick={() => toggle(url)}
              title={isSelected ? "Selecionada (clique para remover)" : "Clique para usar de referencia"}
```

vira:

```tsx
            <button
              type="button"
              key={url}
              onClick={(event) => toggle(url, event)}
              title={isSelected ? "Selecionada (clique para remover)" : "Clique para usar de referencia"}
```

- [ ] **Step 4: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 5: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos passam, sem regressão.

- [ ] **Step 6: Checagem manual no navegador**

Num produto com pelo menos 5 fotos de referência: clicar na 1ª, shift+clique
na 4ª — confirma que 1 a 4 ficam marcadas (e salva no servidor, indicador
"saved" aparece).

- [ ] **Step 7: Commit**

```bash
git add components/ReferencePhotoPicker.tsx
git commit -m "feat(selecao): shift+clique no seletor de fotos de referencia"
```

---

### Task 10: `SourcingBatchPanel.tsx` — só shift+clique (sem persistência)

**Files:**
- Modify: `components/SourcingBatchPanel.tsx`

**Interfaces:**
- Consumes: `useShiftClickRange` (Task 1). **Não** usa
  `lib/selection-storage.ts` — mesmo motivo da Task 9: `toggleChosen` já
  persiste cada mudança direto no servidor
  (`POST /api/sourcing/items/[id]`).
- Produces: nada consumido por outra task desta leva.

Sem teste automatizado dedicado (ver Global Constraints).

- [ ] **Step 1: Adicionar o import**

No topo de `components/SourcingBatchPanel.tsx`:

```ts
import { useShiftClickRange } from "@/components/useShiftClickRange";
```

O arquivo hoje importa de `"react"` só nomeado
(`import { useMemo, useRef, useState } from "react";`) — o
`onCheckboxClick` novo (Step 3/4) usa o tipo `React.MouseEvent`, que
precisa do import default de `React`. Troque essa linha por:

```ts
import React, { useMemo, useRef, useState } from "react";
```

- [ ] **Step 2: Instanciar o hook + aplicar o intervalo em `toggleChosen`**

A função atual (no componente principal, onde `results`/`setResults`
vivem):

```ts
  async function toggleChosen(itemId: string, chosen: boolean) {
    setResults((prev) => prev.map((r) => (r.id === itemId ? { ...r, chosen } : r)));
    await fetch(`/api/sourcing/items/${itemId}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "toggle-chosen", chosen })
    }).catch(() => {});
  }
```

vira (precisa da lista ordenada de ids visíveis — `ranked`, já calculada no
mesmo componente antes de `ResultsTable` ser renderizada; confirme com
`grep -n "const ranked" components/SourcingBatchPanel.tsx`):

```ts
  async function toggleChosen(itemId: string, chosen: boolean) {
    const ids = range.resolveRangeIds(itemId, ranked.map((r) => r.id));
    setResults((prev) => prev.map((r) => (ids.includes(r.id) ? { ...r, chosen } : r)));
    await Promise.all(
      ids.map((id) =>
        fetch(`/api/sourcing/items/${id}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "toggle-chosen", chosen })
        }).catch(() => {})
      )
    );
  }
```

Adicione a instância do hook junto das outras declarações de estado do
componente principal (antes da definição de `toggleChosen`):

```ts
  const range = useShiftClickRange<string>();
```

- [ ] **Step 3: Passar `onCheckboxClick` até `ResultItem`**

`ResultsTable` (componente intermediário) recebe `onToggleChosen` e repassa
pra `ResultItem`. Precisa ganhar `onCheckboxClick` no meio do caminho. O
trecho atual de `ResultsTable`:

```ts
function ResultsTable({
  ranked,
  onChoose,
  onToggleChosen,
  onSendChosen,
  sending,
  sentMsg,
  chosenCount
}: {
  ranked: ResultRow[];
  onChoose: (itemId: string, opt: CandidateOption) => void;
  onToggleChosen: (itemId: string, chosen: boolean) => void;
  onSendChosen: () => void;
  sending: boolean;
  sentMsg: string;
  chosenCount: number;
}) {
```

Confirme a assinatura exata com `grep -n "function ResultsTable" -A 15
components/SourcingBatchPanel.tsx` antes de editar — se bater com o acima,
adicione `onCheckboxClick: (event: React.MouseEvent) => void;` ao tipo e
`onCheckboxClick` à desestruturação, e repasse pra `ResultItem`:

```tsx
        {ranked.map((r, i) => (
          <ResultItem key={r.id} row={r} rank={i + 1} onChoose={onChoose} onToggleChosen={onToggleChosen} onCheckboxClick={onCheckboxClick} />
        ))}
```

No local onde `ResultsTable` é instanciada (no componente principal):

```tsx
        <ResultsTable
          ranked={ranked}
          onChoose={choose}
          onToggleChosen={toggleChosen}
          onSendChosen={sendChosen}
          sending={sending}
          sentMsg={sentMsg}
          chosenCount={results.filter((r) => r.chosen && !r.sent).length}
        />
```

vira:

```tsx
        <ResultsTable
          ranked={ranked}
          onChoose={choose}
          onToggleChosen={toggleChosen}
          onCheckboxClick={range.onCheckboxClick}
          onSendChosen={sendChosen}
          sending={sending}
          sentMsg={sentMsg}
          chosenCount={results.filter((r) => r.chosen && !r.sent).length}
        />
```

- [ ] **Step 4: `ResultItem` recebe e usa `onCheckboxClick`**

O trecho atual:

```ts
function ResultItem({
  row,
  rank,
  onChoose,
  onToggleChosen
}: {
  row: ResultRow;
  rank: number;
  onChoose: (itemId: string, opt: CandidateOption) => void;
  onToggleChosen: (itemId: string, chosen: boolean) => void;
}) {
```

vira:

```ts
function ResultItem({
  row,
  rank,
  onChoose,
  onToggleChosen,
  onCheckboxClick
}: {
  row: ResultRow;
  rank: number;
  onChoose: (itemId: string, opt: CandidateOption) => void;
  onToggleChosen: (itemId: string, chosen: boolean) => void;
  onCheckboxClick: (event: React.MouseEvent) => void;
}) {
```

E o checkbox dentro de `ResultItem`, hoje:

```tsx
              <input type="checkbox" checked={row.chosen} onChange={(e) => onToggleChosen(row.id, e.target.checked)} />
```

vira:

```tsx
              <input type="checkbox" checked={row.chosen} onClick={onCheckboxClick} onChange={(e) => onToggleChosen(row.id, e.target.checked)} />
```

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos passam, sem regressão.

- [ ] **Step 7: Checagem manual no navegador**

Numa análise de sourcing com pelo menos 3 resultados: shift+clique entre o
1º e o 3º marca os 3 como "escolhido".

- [ ] **Step 8: Commit**

```bash
git add components/SourcingBatchPanel.tsx
git commit -m "feat(selecao): shift+clique no painel de sourcing"
```

---

### Task 11: `EnrichMissingPanel.tsx` — só shift+clique (sem persistência)

**Files:**
- Modify: `components/EnrichMissingPanel.tsx`

**Interfaces:**
- Consumes: `useShiftClickRange` (Task 1). **Não** usa
  `lib/selection-storage.ts` — cada clique em "Analisar campos vazios" gera
  uma lista de propostas nova a partir da API; não existe "a mesma lista"
  pra restaurar depois de navegar, então persistir a seleção não teria o
  que restaurar de útil.
- Produces: nada consumido por outra task desta leva.

Sem teste automatizado dedicado (ver Global Constraints).

- [ ] **Step 1: Adicionar o import**

No topo de `components/EnrichMissingPanel.tsx`:

```ts
import { useShiftClickRange } from "@/components/useShiftClickRange";
```

- [ ] **Step 2: Instanciar o hook + adicionar uma função de toggle explícita**

Hoje o `onChange` do checkbox faz o `setChecked` direto, sem função nomeada.
O trecho atual:

```ts
export function EnrichMissingPanel({ productId, bare = false, compact = false }: { productId: string; bare?: boolean; compact?: boolean }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
```

vira:

```ts
export function EnrichMissingPanel({ productId, bare = false, compact = false }: { productId: string; bare?: boolean; compact?: boolean }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const range = useShiftClickRange<string>();

  function toggleChecked(key: string, value: boolean) {
    const ids = range.resolveRangeIds(key, (proposals ?? []).map((p) => p.key));
    setChecked((prev) => {
      const next = { ...prev };
      for (const id of ids) next[id] = value;
      return next;
    });
  }
```

- [ ] **Step 3: Wire no checkbox**

O trecho atual:

```tsx
          <input
            type="checkbox"
            checked={checked[p.key] ?? false}
            onChange={(e) => setChecked((prev) => ({ ...prev, [p.key]: e.target.checked }))}
            className="h-4 w-4"
          />
```

vira:

```tsx
          <input
            type="checkbox"
            checked={checked[p.key] ?? false}
            onClick={range.onCheckboxClick}
            onChange={(e) => toggleChecked(p.key, e.target.checked)}
            className="h-4 w-4"
          />
```

- [ ] **Step 4: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 5: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos passam, sem regressão.

- [ ] **Step 6: Checagem manual no navegador**

Num produto com pelo menos 4 campos faltando: clicar "Analisar campos
vazios", shift+clique entre a 1ª e a 4ª proposta desmarca as 4 de uma vez.

- [ ] **Step 7: Commit**

```bash
git add components/EnrichMissingPanel.tsx
git commit -m "feat(selecao): shift+clique no painel de enriquecimento de campos"
```

---

### Task 12: Entrada em "Novidades" + verificação final

**Files:**
- Modify: `lib/patch-notes.ts`

**Interfaces:**
- Consumes: nada novo.
- Produces: nada consumido por outra task — é a última.

- [ ] **Step 1: Adicionar a entrada no topo de `PATCH_NOTES`**

Em `lib/patch-notes.ts`, adicione no início do array:

```ts
  {
    date: "2026-08-14",
    title: "Selecionar vários produtos de uma vez com shift+clique",
    description:
      "Em qualquer tela com caixinha de seleção (Produtos, Precificação, revisão de concorrentes, fotos de referência, sourcing, enriquecimento de campos), agora dá pra clicar num item, segurar Shift e clicar em outro mais abaixo/acima pra marcar todo o intervalo de uma vez — igual Bling/Excel/Gmail. Na tela de Produtos e nas de Precificação, a seleção também continua marcada se você sair e voltar pra tela, enquanto a aba do navegador ficar aberta."
  },
```

- [ ] **Step 2: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 3: Rodar a suíte completa**

Run: `npm test`
Expected: todos os arquivos passam — citar a contagem final de
arquivos/testes (convenção do `HANDOFF.md`).

- [ ] **Step 4: Checagem manual final**

Repassar rapidamente pelas 9 telas (produtos, 4 de precificação, revisão de
concorrentes, fotos de referência, sourcing, enriquecimento) confirmando
que o shift+clique funciona em cada uma — a checagem detalhada já foi feita
task a task, este é só um passe de confirmação final antes de fechar.

- [ ] **Step 5: Commit**

```bash
git add lib/patch-notes.ts
git commit -m "docs(patch-notes): selecao por shift+clique e persistencia"
```

---
