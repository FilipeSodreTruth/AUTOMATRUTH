# Importação Bling por Lista de Códigos Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Permitir informar uma lista de códigos/SKUs na tela de import do Bling e importar/atualizar só esses produtos (com variações incluídas automaticamente), em vez de sempre trazer a conta inteira.

**Architecture:** O filtro acontece inteiramente no nosso lado, depois da listagem de resumos (que já é barata) e antes de qualquer chamada cara (detalhe, foto). `ImportOptions` (já existe) ganha um campo `codes`; a rota de import passa a aceitar um corpo JSON opcional; o botão ganha uma textarea opcional.

**Tech Stack:** Next.js (route handler), React (client component), Vitest.

## Global Constraints

- Campo de códigos vazio/ausente preserva o comportamento atual exatamente como está hoje — sem nenhuma mudança de fluxo quando não usado.
- O filtro só considera produtos pai/simples (itens sem `idProdutoPai` na listagem) — nunca um item que já é ele mesmo uma variação solta.
- Variações de um produto pai que bateu no filtro continuam entrando automaticamente (elas já vêm embutidas no detalhe do pai, isso não muda).
- Código colado sem correspondência não interrompe a importação dos demais — só entra na lista `notFoundCodes` do resumo.
- Comparação de código é sem diferenciar maiúsculas/minúsculas, com espaços nas pontas ignorados.
- Sem migration.
- Testes leves — cobertura mínima e focada (3 casos no motor de import), sem suíte nova pra UI do botão — preferência explícita do usuário confirmada nesta sessão.
- Ver spec completa em `docs/superpowers/specs/2026-07-31-bling-import-por-lista-de-codigos-design.md`.

---

### Task 1: Filtro por código no motor de import

**Files:**
- Modify: `lib/bling-import.ts` (`ImportSummary`, `ImportOptions`, `importBlingProducts`)
- Test: `tests/bling-import.test.ts`

**Interfaces:**
- Consumes: nenhuma dependência de task anterior (task inicial).
- Produces: `ImportOptions.codes?: string[] | null` e `ImportSummary.notFoundCodes: string[]` — consumidos pela Task 2 (rota) e Task 3 (botão).

- [ ] **Step 1: Escrever os testes que ainda vão falhar (o filtro ainda não existe)**

No arquivo `tests/bling-import.test.ts`, adicionar um novo bloco `describe` (pode ir logo depois do bloco `describe("importBlingProducts com maxNewProducts (conta cliente)", ...)`, reaproveitando os mocks/fixtures já declarados no topo do arquivo: `blingFetch`, `findFirst`, `create`, `importBlingProducts`):

```ts
describe("importBlingProducts com filtro de codigos", () => {
  function listaComTres() {
    blingFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: {
        data: [
          { id: 1, codigo: "ABC-1", nome: "Produto A" },
          { id: 2, codigo: "abc-2", nome: "Produto B" },
          { id: 3, codigo: "XYZ-3", nome: "Produto C" }
        ]
      }
    });
  }

  it("so busca detalhe dos produtos cujo codigo bate com a lista (sem diferenciar maiusculas)", async () => {
    listaComTres();
    blingFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: { data: { id: 1, codigo: "ABC-1", nome: "Produto A" } }
    });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: "novo" });

    const summary = await importBlingProducts("proj1", { codes: ["abc-1"] });

    expect(summary.created).toBe(1);
    expect(summary.notFoundCodes).toEqual([]);
    // So 2 chamadas ao Bling no total: a listagem + o detalhe do unico produto
    // que bateu - Produto B e Produto C nunca tem detalhe buscado.
    expect(blingFetch).toHaveBeenCalledTimes(2);
  });

  it("codigo colado sem correspondencia entra em notFoundCodes, sem travar os demais", async () => {
    listaComTres();
    blingFetch.mockResolvedValueOnce({
      ok: true,
      status: 200,
      body: { data: { id: 2, codigo: "ABC-2", nome: "Produto B" } }
    });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: "novo" });

    const summary = await importBlingProducts("proj1", { codes: ["ABC-2", "NAO-EXISTE"] });

    expect(summary.created).toBe(1);
    expect(summary.notFoundCodes).toEqual(["NAO-EXISTE"]);
  });

  it("sem filtro (codes ausente): importa tudo, notFoundCodes vazio", async () => {
    listaComTres();
    for (const id of [1, 2, 3]) {
      blingFetch.mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id, codigo: `COD-${id}`, nome: `Produto ${id}` } }
      });
    }
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: "novo" });

    const summary = await importBlingProducts("proj1");

    expect(summary.created).toBe(3);
    expect(summary.notFoundCodes).toEqual([]);
  });
});
```

- [ ] **Step 2: Rodar os testes e confirmar que falham**

Run: `npx vitest run tests/bling-import.test.ts -t "filtro de codigos"`
Expected: os 3 testes novos falham (`ImportOptions` ainda não tem `codes`, `notFoundCodes` ainda não existe no resumo).

- [ ] **Step 3: Implementar o filtro em `lib/bling-import.ts`**

Adicionar `notFoundCodes: string[];` em `ImportSummary` (logo depois de `limitMessage?: string;`):

```ts
export interface ImportSummary {
  created: number;
  updated: number;
  products: { created: number; updated: number };
  variations: { created: number; updated: number };
  skipped: number;
  imagesImported: number;
  errors: Array<{ name: string; error: string }>;
  notImported: number;
  limitMessage?: string;
  // Codigos colados no filtro que nao bateram com nenhum produto pai/simples
  // da conta Bling. Vazio quando o filtro nao esta ativo ou quando todos bateram.
  notFoundCodes: string[];
}
```

Adicionar `codes?: string[] | null;` em `ImportOptions`:

```ts
export interface ImportOptions {
  // Teto de ProductReview NOVOS neste import (conta cliente: importAvailable).
  // undefined/null = sem teto (projeto interno).
  maxNewProducts?: number | null;
  // Lista de codigos/SKUs pra importar so esses produtos pai/simples (com
  // variacoes incluidas automaticamente, ja que vem embutidas no detalhe do
  // pai). undefined/null/vazio = importa a conta inteira (comportamento atual).
  codes?: string[] | null;
}
```

Adicionar, antes de `importBlingProducts`, a função de normalização:

```ts
// Mapa "codigo normalizado (maiusculo, sem espaco nas pontas)" -> "codigo
// original digitado" - preserva a grafia original pra reportar em
// notFoundCodes, mas compara sem diferenciar maiusculas/minusculas.
function normalizeCodesFilter(codes: string[] | null | undefined): Map<string, string> | null {
  if (!codes || !codes.length) return null;
  const map = new Map<string, string>();
  for (const raw of codes) {
    const trimmed = String(raw ?? "").trim();
    if (!trimmed) continue;
    map.set(trimmed.toUpperCase(), trimmed);
  }
  return map.size ? map : null;
}
```

Dentro de `importBlingProducts`, adicionar `notFoundCodes: []` ao objeto `summary` inicial (junto com os outros campos), trocar `const products = await listBlingProducts(projectId);` por `let products = ...` e aplicar o filtro logo em seguida:

```ts
export async function importBlingProducts(projectId: string, options: ImportOptions = {}): Promise<ImportSummary> {
  const summary: ImportSummary = {
    created: 0,
    updated: 0,
    products: { created: 0, updated: 0 },
    variations: { created: 0, updated: 0 },
    skipped: 0,
    imagesImported: 0,
    errors: [],
    notImported: 0,
    notFoundCodes: []
  };
  const maxNew = typeof options.maxNewProducts === "number" && Number.isFinite(options.maxNewProducts)
    ? Math.max(0, Math.trunc(options.maxNewProducts))
    : null;
  const atLimit = () => maxNew !== null && summary.created >= maxNew;
  let products = await listBlingProducts(projectId);

  const codesFilter = normalizeCodesFilter(options.codes);
  if (codesFilter) {
    const matchedKeys = new Set<string>();
    products = products.filter((item) => {
      if (item.idProdutoPai || !item.codigo) return false;
      const key = item.codigo.trim().toUpperCase();
      if (!codesFilter.has(key)) return false;
      matchedKeys.add(key);
      return true;
    });
    summary.notFoundCodes = [...codesFilter.entries()]
      .filter(([key]) => !matchedKeys.has(key))
      .map(([, original]) => original);
  }

  for (const [index, item] of products.entries()) {
```

(o resto do laço `for` continua exatamente igual — não precisa mexer em mais nada depois desse ponto).

- [ ] **Step 4: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/bling-import.test.ts`
Expected: PASS (todos os testes do arquivo, incluindo os 3 novos)

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: sem erros novos.

- [ ] **Step 6: Commit**

```bash
git add lib/bling-import.ts tests/bling-import.test.ts
git commit -m "feat(bling): filtro por lista de codigos no motor de import"
```

---

### Task 2: Rota aceita a lista de códigos

**Files:**
- Modify: `app/api/import/bling/route.ts`

**Interfaces:**
- Consumes: `ImportOptions.codes` (Task 1).
- Produces: `POST /api/import/bling` aceita corpo JSON opcional `{ codes?: string[] }`, repassado para `importBlingProducts`. Consumido pela Task 3 (botão).

- [ ] **Step 1: Ler o corpo da requisição e repassar `codes`**

Em `app/api/import/bling/route.ts`, trocar a assinatura de `POST` (hoje sem parâmetro) e ler o corpo:

```ts
export async function POST(request: Request) {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });
  if (normalizeErp(project.erp) !== "bling") {
    return NextResponse.json({ ok: false, error: "Este projeto nao e um projeto Bling." }, { status: 409 });
  }
  const connection = await getBlingConnectionStatus(project.id);
  if (!connection.connected) {
    return NextResponse.json({ ok: false, error: "Conecte o Bling antes de importar." }, { status: 409 });
  }

  const gate = await gateProjectMutation(project.id);
  if (gate) return gate;
  const allowance = await checkImportAllowance(project.id, 1);
  if (!allowance.allowed) return NextResponse.json({ ok: false, error: allowance.error }, { status: 403 });

  const accountId = await accountIdForProject(project.id);
  const usage = accountId ? await getAccountUsage(accountId) : null;

  const body = await request.json().catch(() => ({})) as { codes?: unknown };
  const codes = Array.isArray(body.codes)
    ? body.codes.filter((c): c is string => typeof c === "string")
    : undefined;

  try {
    const summary = await importBlingProducts(project.id, {
      maxNewProducts: usage ? usage.importAvailable : null,
      codes
    });
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Falha ao importar do Bling." }, { status: 500 });
  }
}
```

(o restante da função — checagens de `project`/`connection`/`gate`/`allowance`/`accountId`/`usage` — já existe hoje e não muda, só o corpo é lido e repassado antes da chamada final).

- [ ] **Step 2: Checar tipos**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 3: Rodar a suíte da rota de import**

Run: `npx vitest run tests/bling-import-route.test.ts`
Expected: PASS (nenhum teste existente depende de `POST()` sem argumento — `request.json()` com corpo vazio/ausente já cai no `.catch(() => ({}))` e mantém `codes: undefined`, comportamento idêntico ao atual).

- [ ] **Step 4: Commit**

```bash
git add app/api/import/bling/route.ts
git commit -m "feat(bling): rota de import aceita lista de codigos"
```

---

### Task 3: Campo de códigos no botão de import

**Files:**
- Modify: `components/BlingImportButton.tsx`

**Interfaces:**
- Consumes: a rota da Task 2 (`POST /api/import/bling` com `{ codes }`), `ImportSummary.notFoundCodes` (Task 1, já vem no JSON de resposta).
- Produces: nada consumido por outra task (task final).

- [ ] **Step 1: Reescrever `components/BlingImportButton.tsx`**

```tsx
"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Download, Loader2 } from "lucide-react";
import { Button, Textarea } from "@/components/ui";

interface Status {
  connected: boolean;
}

interface ImportBreakdown {
  created: number;
  updated: number;
}

interface ImportResponse {
  ok?: boolean;
  error?: string;
  created?: number;
  updated?: number;
  skipped?: number;
  imagesImported?: number;
  errors?: unknown[];
  products?: ImportBreakdown;
  variations?: ImportBreakdown;
  notImported?: number;
  limitMessage?: string;
  notFoundCodes?: string[];
}

function parseCodesInput(value: string): string[] {
  return value
    .split(/[\n,]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

// Puxa os produtos da conta Bling conectada pra dentro do projeto: cria os
// novos e ATUALIZA os existentes por blingProductId/SKU, inclusive o custo
// (alimenta a aba de Precificacao). Uma unica chamada importa tudo - o
// servidor pagina e faz upsert produto a produto (ver app/api/import/bling).
// Campo de codigos opcional: quando preenchido, so os produtos pai/simples
// que baterem sao processados (variacoes entram junto automaticamente).
export function BlingImportButton() {
  const router = useRouter();
  const [status, setStatus] = useState<Status | null>(null);
  const [running, setRunning] = useState(false);
  const [codesInput, setCodesInput] = useState("");
  const [message, setMessage] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  async function refresh() {
    try {
      const res = await fetch("/api/import/bling");
      const data = await res.json();
      if (res.ok && data.ok) setStatus({ connected: Boolean(data.connected) });
    } catch {
      setStatus({ connected: false });
    }
  }

  useEffect(() => {
    refresh();
  }, []);

  async function run() {
    if (!status?.connected) return;
    const codes = parseCodesInput(codesInput);
    const confirmMessage = codes.length
      ? `Importar só os ${codes.length} código(s)/SKU(s) informado(s)? Cria os novos e ATUALIZA os que já existem (por SKU/vínculo Bling), inclusive o custo.`
      : "Importar produtos do Bling? Cria os novos e ATUALIZA os que ja existem (por SKU/vinculo Bling), inclusive o custo.";
    const ok = window.confirm(confirmMessage);
    if (!ok) return;

    setRunning(true);
    setMessage(null);
    try {
      const res = await fetch("/api/import/bling", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(codes.length ? { codes } : {})
      });
      const data = (await res.json().catch(() => ({}))) as ImportResponse;
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao importar.");
      const errorNote = data.errors?.length ? ` · ${data.errors.length} com erro` : "";
      const productNote = data.products
        ? `produtos: ${data.products.created} criado(s), ${data.products.updated} atualizado(s)`
        : `${data.created} criado(s), ${data.updated} atualizado(s)`;
      const variationNote =
        data.variations && (data.variations.created || data.variations.updated)
          ? `; variacoes: ${data.variations.created} criada(s), ${data.variations.updated} atualizada(s)`
          : "";
      const imagesNote = data.imagesImported ? `; ${data.imagesImported} com foto do Bling` : "";
      const limitNote = data.limitMessage ? ` ${data.limitMessage}` : "";
      const notFoundNote = data.notFoundCodes?.length
        ? `; ${data.notFoundCodes.length} código(s) não encontrado(s): ${data.notFoundCodes.join(", ")}`
        : "";
      setMessage({
        type: "ok",
        text: `Importado ✔ — ${productNote}${variationNote}${imagesNote}${data.skipped ? `, ${data.skipped} pulado(s)` : ""}${errorNote}.${limitNote}${notFoundNote}`
      });
      router.refresh();
      await refresh();
    } catch (e) {
      setMessage({ type: "err", text: e instanceof Error ? e.message : "Falha ao importar." });
    } finally {
      setRunning(false);
    }
  }

  if (!status?.connected) return null;

  return (
    <div className="flex flex-col items-start gap-2">
      <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
        Importar só estes códigos/SKUs (um por linha ou separados por vírgula, opcional)
        <Textarea
          className="mt-1 min-h-20 w-full max-w-md"
          value={codesInput}
          onChange={(event) => setCodesInput(event.target.value)}
          placeholder={"KIT1BR1PRPSGA\nOUTRO-CODIGO, MAIS-UM"}
          disabled={running}
        />
      </label>
      <Button type="button" variant="ghost" onClick={run} disabled={running}>
        {running ? <Loader2 size={15} className="animate-spin" /> : <Download size={15} />}
        Importar do Bling
      </Button>
      <p className="text-xs" style={{ color: "var(--muted)" }}>Cria/atualiza produtos por SKU, inclusive o custo (alimenta a Precificação). Campo de códigos vazio importa a conta inteira.</p>
      {message && (
        <p className="text-xs font-medium" style={{ color: message.type === "ok" ? "var(--ok)" : "var(--danger)" }}>{message.text}</p>
      )}
    </div>
  );
}
```

- [ ] **Step 2: Checar tipos**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 3: Verificação manual**

Rodar `npm run dev`, abrir a tela do Bling (`/bling`) com um projeto conectado, colar 2-3 códigos reais de produtos existentes na conta, clicar "Importar do Bling" e conferir: (a) só esses produtos aparecem no resumo como criados/atualizados; (b) deixar o campo vazio e importar de novo confirma que o comportamento de importar tudo continua igual a antes.

- [ ] **Step 4: Commit**

```bash
git add components/BlingImportButton.tsx
git commit -m "feat(bling): campo de codigos/SKUs no botao de import"
```

## Self-Review Notes

- Cobertura da spec: filtro no motor (Task 1) implementa a seção 2 e 3 (filtro na listagem + `notFoundCodes`); rota (Task 2) implementa a seção 4 (corpo JSON `{ codes }`); botão (Task 3) implementa a seção 1 (textarea) e a segunda metade da seção 4 (mensagem final com não-encontrados). A seção "interação com maxNewProducts" não precisa de task própria — já é satisfeita de graça pela ordem das operações em `importBlingProducts` (filtro roda antes do laço que checa `maxNewProducts`), confirmado pelo teste `"produto ja existente (update) nao gasta o teto"` já existente continuar passando sem alteração.
- Tipos consistentes: `ImportOptions.codes`/`ImportSummary.notFoundCodes` (Task 1) usados com os mesmos nomes exatos na Task 2 (corpo da rota) e Task 3 (resposta JSON no cliente).
