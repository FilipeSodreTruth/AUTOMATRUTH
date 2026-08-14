# Retirada de código de barra para uso externo — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nova aba `/codigo-barras` onde qualquer operador interno escolhe uma
quantidade de códigos do pool interno (`BarcodePoolCode`) e um nome de
projeto livre (fora do AutomaTruth), confirma, e recebe os códigos numa lista
pronta pra copiar — com o log em `/settings` continuando a mostrar quem
retirou, quantos, quando e pra qual projeto.

**Architecture:** Reaproveita o pool existente (`prisma.barcodePoolCode`,
`status: "available" | "assigned"`) sem mudança de schema. Uma função nova em
`lib/barcode-assignment.ts` (`withdrawBarcodesForExternalUse`) roda o mesmo
compare-and-swap por código já usado em `assignBarcodeToProduct`, mas sem
vincular a um `ProductReview` — só grava `assignedProjectName` (texto livre),
deixando `assignedProjectId`/`assignedProductReviewId`/`assignedProductSku`
sempre `null`. Uma rota nova (`POST /api/products/barcode/withdraw`) expõe
isso pra um componente client novo (`BarcodeWithdrawalPanel`) numa página
nova, com confirmação via `ConfirmDialog` (reaproveitado) antes de gastar os
códigos. O painel de log existente (`BarcodePoolPanel.tsx` em `/settings`)
ganha um ajuste de uma linha no agrupamento pra cada projeto externo virar
seu próprio grupo em vez de cair todos juntos em "sem projeto".

**Tech Stack:** Next.js App Router, Prisma/Postgres, React (client
components), Vitest (mocks de `@/lib/prisma`, sem banco real nos testes).

## Global Constraints

- pt-BR em toda UI, mensagem de erro e comentário de código (ver `CLAUDE.md`).
- Rotas de API sempre devolvem `NextResponse.json({ ok: boolean, ..., error?: string })` com status HTTP condizente (401 sem sessão, 403 sem acesso, 400 input inválido).
- Cores só via as CSS custom properties de `app/globals.css` (`--ink`, `--muted`, `--panel`, `--warn`, `--ok`, `--danger`, `--line`), aplicadas com `style={{}}` inline — nunca classe Tailwind de cor hardcoded.
- `BarcodePoolCode` é append-only por design: nenhum código atribuído volta pro pool nesta feature (diferente do caso de corrida do fluxo por produto, que não existe aqui pois não há `ProductReview` envolvido).
- Cliente (`role === "cliente"`) nunca acessa esta feature — nem a página, nem a rota.
- Sem teste de componente `.tsx` dedicado pra `BarcodeWithdrawalPanel` (mesma decisão de specs anteriores deste repo — sem infraestrutura de teste de componente React); cobertura via `tsc --noEmit` e checagem manual no navegador.

---

### Task 1: `withdrawBarcodesForExternalUse` + rota `POST /api/products/barcode/withdraw`

**Files:**
- Modify: `lib/barcode-assignment.ts`
- Create: `app/api/products/barcode/withdraw/route.ts`
- Test: `tests/product-barcode-withdraw-route.test.ts`

**Interfaces:**
- Consumes: `prisma` (`@/lib/prisma`), `getSessionUser`/`isCliente` (`@/lib/session`).
- Produces: `withdrawBarcodesForExternalUse(quantity: number, projectName: string, user: { id: string; email: string }): Promise<{ codes: string[]; requested: number }>` exportado de `lib/barcode-assignment.ts` — usado só pela rota desta task. Rota `POST /api/products/barcode/withdraw` com body `{ projectName: string, quantity: number }`, resposta de sucesso `{ ok: true, codes: string[], requested: number, poolExhausted: boolean }` (200) — usada pela Task 3 (`BarcodeWithdrawalPanel`).

- [ ] **Step 1: Escrever os testes que falham**

Crie `tests/product-barcode-withdraw-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isCliente: (user: any) => user?.role === "cliente" }));

const { barcodeFindFirst, barcodeUpdateMany, transaction } = vi.hoisted(() => ({
  barcodeFindFirst: vi.fn(),
  barcodeUpdateMany: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    barcodePoolCode: { findFirst: barcodeFindFirst, updateMany: barcodeUpdateMany },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/products/barcode/withdraw/route";
import { getSessionUser } from "@/lib/session";

const operator = { id: "user-1", email: "user@example.com", role: "operador" };

function request(body: unknown) {
  return new Request("http://localhost/api/products/barcode/withdraw", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  barcodeFindFirst.mockReset();
  barcodeUpdateMany.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({ barcodePoolCode: { findFirst: barcodeFindFirst, updateMany: barcodeUpdateMany } }));

  vi.mocked(getSessionUser).mockResolvedValue(operator as never);
});

describe("POST /api/products/barcode/withdraw", () => {
  it("sem sessao -> 401", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);
    const response = await POST(request({ projectName: "Loja X", quantity: 5 }));
    expect(response.status).toBe(401);
  });

  it("cliente nao pode retirar codigo -> 403", async () => {
    vi.mocked(getSessionUser).mockResolvedValue({ ...operator, role: "cliente" } as never);
    const response = await POST(request({ projectName: "Loja X", quantity: 5 }));
    expect(response.status).toBe(403);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("nome do projeto vazio -> 400", async () => {
    const response = await POST(request({ projectName: "   ", quantity: 5 }));
    expect(response.status).toBe(400);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("quantidade invalida (zero, negativa ou nao inteira) -> 400", async () => {
    for (const quantity of [0, -1, 1.5, "abc"]) {
      const response = await POST(request({ projectName: "Loja X", quantity }));
      expect(response.status).toBe(400);
    }
    expect(transaction).not.toHaveBeenCalled();
  });

  it("pool com codigo pra todos -> retira a quantidade pedida, sem vincular produto/projeto interno", async () => {
    barcodeFindFirst
      .mockResolvedValueOnce({ id: "code-1", code: "7891234500001" })
      .mockResolvedValueOnce({ id: "code-2", code: "7891234500002" });
    barcodeUpdateMany.mockResolvedValue({ count: 1 });

    const response = await POST(request({ projectName: "Loja Externa", quantity: 2 }));
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      ok: true,
      codes: ["7891234500001", "7891234500002"],
      requested: 2,
      poolExhausted: false
    });
    expect(barcodeUpdateMany).toHaveBeenCalledWith({
      where: { id: "code-1", status: "available" },
      data: {
        status: "assigned",
        assignedAt: expect.any(Date),
        assignedProjectName: "Loja Externa",
        assignedByUserId: "user-1",
        assignedByUserEmail: "user@example.com"
      }
    });
  });

  it("pool esgota no meio -> retira o quanto der, para e avisa", async () => {
    barcodeFindFirst
      .mockResolvedValueOnce({ id: "code-1", code: "7891234500001" }) // item 1: unico codigo do pool
      .mockResolvedValueOnce(null); // item 2: pool ja esgotou
    barcodeUpdateMany.mockResolvedValue({ count: 1 });

    const response = await POST(request({ projectName: "Loja Externa", quantity: 3 }));
    const payload = await response.json();

    expect(payload).toEqual({
      ok: true,
      codes: ["7891234500001"],
      requested: 3,
      poolExhausted: true
    });
    // Para assim que esgota - nao tenta o 3o item (so 2 chamadas de transacao, nao 3).
    expect(transaction).toHaveBeenCalledTimes(2);
  });

  it("corrida: primeiro codigo ja foi pego por outro operador -> tenta o proximo dentro da mesma retirada", async () => {
    barcodeFindFirst
      .mockResolvedValueOnce({ id: "code-1", code: "7891234500001" })
      .mockResolvedValueOnce({ id: "code-2", code: "7891234500002" });
    barcodeUpdateMany
      .mockResolvedValueOnce({ count: 0 })
      .mockResolvedValueOnce({ count: 1 });

    const response = await POST(request({ projectName: "Loja Externa", quantity: 1 }));
    const payload = await response.json();

    expect(payload).toEqual({ ok: true, codes: ["7891234500002"], requested: 1, poolExhausted: false });
    expect(barcodeFindFirst).toHaveBeenCalledTimes(2);
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falham**

Run: `npx vitest run tests/product-barcode-withdraw-route.test.ts`
Expected: FAIL — `Cannot find module '@/app/api/products/barcode/withdraw/route'` (rota ainda não existe).

- [ ] **Step 3: Implementar `withdrawBarcodesForExternalUse`**

Adicione ao final de `lib/barcode-assignment.ts` (mantendo o `import`/tipos já existentes no topo do arquivo):

```ts
export type BarcodeWithdrawalResult = { codes: string[]; requested: number };

// Retira uma quantidade de codigos do pool pra uso FORA do AutomaTruth -
// mesmo compare-and-swap por codigo de assignBarcodeToProduct, mas sem
// produto: grava so assignedProjectName (texto livre digitado no form).
// assignedProjectId/assignedProductReviewId/assignedProductSku ficam null -
// e assim que o log em /settings distingue isso de uma atribuicao a produto.
// Para assim que o pool esgota, mesmo que nao tenha atendido a quantidade
// inteira pedida - nunca falha tudo por causa do resto.
export async function withdrawBarcodesForExternalUse(
  quantity: number,
  projectName: string,
  user: { id: string; email: string }
): Promise<BarcodeWithdrawalResult> {
  const codes: string[] = [];

  for (let i = 0; i < quantity; i++) {
    const code = await prisma.$transaction(async (database) => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const next = await database.barcodePoolCode.findFirst({
          where: { status: "available" },
          orderBy: { importedAt: "asc" }
        });
        if (!next) return null;

        const result = await database.barcodePoolCode.updateMany({
          where: { id: next.id, status: "available" },
          data: {
            status: "assigned",
            assignedAt: new Date(),
            assignedProjectName: projectName,
            assignedByUserId: user.id,
            assignedByUserEmail: user.email
          }
        });
        if (result.count === 1) return next.code as string;
      }
      return null;
    });

    if (!code) break;
    codes.push(code);
  }

  return { codes, requested: quantity };
}
```

- [ ] **Step 4: Implementar a rota**

Crie `app/api/products/barcode/withdraw/route.ts`:

```ts
import { NextResponse } from "next/server";
import { withdrawBarcodesForExternalUse } from "@/lib/barcode-assignment";
import { getSessionUser, isCliente } from "@/lib/session";

// Retira uma quantidade de codigos do pool interno pra uso em um projeto
// FORA do AutomaTruth - nome do projeto e texto livre, sem vinculo com
// Project nem ProductReview. Mesma regra de acesso da atribuicao por
// produto: qualquer conta interna pode, cliente nao pode.
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });
  if (isCliente(user)) {
    return NextResponse.json({ ok: false, error: "Clientes nao podem retirar codigo de barra." }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const projectName = String(body.projectName ?? "").trim();
  const quantity = Number(body.quantity);

  if (!projectName) {
    return NextResponse.json({ ok: false, error: "Informe o nome do projeto." }, { status: 400 });
  }
  if (!Number.isInteger(quantity) || quantity < 1) {
    return NextResponse.json({ ok: false, error: "Quantidade invalida." }, { status: 400 });
  }

  const { codes, requested } = await withdrawBarcodesForExternalUse(quantity, projectName, user);

  return NextResponse.json({ ok: true, codes, requested, poolExhausted: codes.length < requested });
}
```

- [ ] **Step 5: Rodar e confirmar que passam**

Run: `npx vitest run tests/product-barcode-withdraw-route.test.ts`
Expected: 7 testes passam.

- [ ] **Step 6: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 7: Commit**

```bash
git add lib/barcode-assignment.ts app/api/products/barcode/withdraw/route.ts tests/product-barcode-withdraw-route.test.ts
git commit -m "feat(barcode): retirada de codigo do pool para uso externo (lib + rota)"
```

---

### Task 2: Ajustar agrupamento do log em `BarcodePoolPanel.tsx`

**Files:**
- Modify: `components/BarcodePoolPanel.tsx`
- Test: `tests/barcode-pool-panel-group.test.ts`

**Interfaces:**
- Consumes: nada novo.
- Produces: `groupByProject` passa a ser exportado de `components/BarcodePoolPanel.tsx` com assinatura inalterada (`(rows: BarcodeAssignedRow[]) => ProjectGroup[]`) — só a lógica interna de chave muda. Nenhum outro arquivo depende disso ainda (a Task 3 não usa este componente).

- [ ] **Step 1: Escrever o teste que falha**

Crie `tests/barcode-pool-panel-group.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { groupByProject, type BarcodeAssignedRow } from "@/components/BarcodePoolPanel";

function row(overrides: Partial<BarcodeAssignedRow>): BarcodeAssignedRow {
  return {
    id: "row-1",
    code: "7891234500001",
    projectId: null,
    projectName: null,
    productSku: null,
    userEmail: "user@example.com",
    assignedAt: "2026-08-14T10:00:00.000Z",
    ...overrides
  };
}

describe("groupByProject", () => {
  it("agrupa atribuicoes normais pelo projectId (produto interno)", () => {
    const rows = [
      row({ id: "r1", projectId: "project-1", projectName: "Projeto X", productSku: "SKU-1" }),
      row({ id: "r2", projectId: "project-1", projectName: "Projeto X", productSku: "SKU-2" })
    ];
    const groups = groupByProject(rows);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ projectId: "project-1", projectName: "Projeto X" });
    expect(groups[0].rows).toHaveLength(2);
  });

  it("retiradas externas (sem projectId) agrupam pelo nome do projeto digitado, um grupo por nome", () => {
    const rows = [
      row({ id: "r1", projectId: null, projectName: "Loja Externa A", productSku: null }),
      row({ id: "r2", projectId: null, projectName: "Loja Externa A", productSku: null }),
      row({ id: "r3", projectId: null, projectName: "Loja Externa B", productSku: null })
    ];
    const groups = groupByProject(rows);
    expect(groups).toHaveLength(2);
    const a = groups.find((g) => g.projectName === "Loja Externa A");
    const b = groups.find((g) => g.projectName === "Loja Externa B");
    expect(a?.rows).toHaveLength(2);
    expect(b?.rows).toHaveLength(1);
  });

  it("sem projectId nem projectName cai em sem-projeto", () => {
    const rows = [row({ id: "r1", projectId: null, projectName: null })];
    const groups = groupByProject(rows);
    expect(groups).toHaveLength(1);
    expect(groups[0].projectName).toBe("(sem projeto)");
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/barcode-pool-panel-group.test.ts`
Expected: FAIL — `groupByProject` não é exportado de `@/components/BarcodePoolPanel` (erro de import/undefined).

- [ ] **Step 3: Exportar e ajustar a chave de agrupamento**

Em `components/BarcodePoolPanel.tsx`, troque:

```ts
function groupByProject(rows: BarcodeAssignedRow[]): ProjectGroup[] {
  const map = new Map<string, ProjectGroup>();
  for (const row of rows) {
    const key = row.projectId ?? "sem-projeto";
```

por:

```ts
export function groupByProject(rows: BarcodeAssignedRow[]): ProjectGroup[] {
  const map = new Map<string, ProjectGroup>();
  for (const row of rows) {
    // Retirada externa (sem projectId): agrupa pelo nome digitado no form,
    // senao toda retirada externa cairia junta em "sem-projeto" e esconderia
    // qual projeto externo foi cada uma.
    const key = row.projectId ?? row.projectName ?? "sem-projeto";
```

(o resto do corpo da função não muda).

- [ ] **Step 4: Rodar e confirmar que passam**

Run: `npx vitest run tests/barcode-pool-panel-group.test.ts`
Expected: 3 testes passam.

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Commit**

```bash
git add components/BarcodePoolPanel.tsx tests/barcode-pool-panel-group.test.ts
git commit -m "fix(barcode): agrupa retiradas externas por nome de projeto no log admin"
```

---

### Task 3: Página `/codigo-barras` + `BarcodeWithdrawalPanel`

**Files:**
- Create: `components/BarcodeWithdrawalPanel.tsx`
- Create: `app/codigo-barras/page.tsx`

**Interfaces:**
- Consumes: `POST /api/products/barcode/withdraw` (Task 1), `ConfirmDialog` (`@/components/ConfirmDialog`), `Panel`/`Kicker` (`@/components/hud`), `Button`/`Input`/`Textarea` (`@/components/ui`), `getSessionUser`/`isCliente` (`@/lib/session`), `prisma` (`@/lib/prisma`).
- Produces: componente `BarcodeWithdrawalPanel({ availableCount: number })` e página `/codigo-barras` — usados só aqui. Nenhum outro arquivo depende disso ainda (a Task 4 só referencia a rota `/codigo-barras`, não o componente).

Sem teste automatizado dedicado nesta task (ver Global Constraints) — verificação por `tsc --noEmit` e checagem manual no navegador ao final da Task 5.

- [ ] **Step 1: Criar o componente `BarcodeWithdrawalPanel`**

Crie `components/BarcodeWithdrawalPanel.tsx`:

```tsx
"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ScanBarcode } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Panel } from "@/components/hud";
import { Button, Input, Textarea } from "@/components/ui";

const LOW_STOCK_THRESHOLD = 50;

type WithdrawResult = { codes: string[]; requested: number; poolExhausted: boolean };

// Tela de retirada de codigo de barra pro FILIPE liberar codigo pra uso fora
// do AutomaTruth - digita nome do projeto (texto livre) + quantidade,
// confirma, e recebe a lista pronta pra copiar. Gasto e permanente (mesma
// regra do resto do pool), por isso passa por ConfirmDialog antes.
export function BarcodeWithdrawalPanel({ availableCount }: { availableCount: number }) {
  const router = useRouter();
  const [projectName, setProjectName] = useState("");
  const [quantity, setQuantity] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<WithdrawResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const parsedQuantity = Number(quantity);
  const canSubmit = projectName.trim().length > 0 && Number.isInteger(parsedQuantity) && parsedQuantity >= 1;

  async function withdraw() {
    setConfirmOpen(false);
    setRunning(true);
    setError(null);
    setResult(null);
    setCopied(false);
    try {
      const response = await fetch("/api/products/barcode/withdraw", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ projectName: projectName.trim(), quantity: parsedQuantity })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao retirar códigos.");
      setResult({ codes: data.codes, requested: data.requested, poolExhausted: data.poolExhausted });
      setProjectName("");
      setQuantity("");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Falha ao retirar códigos.");
    } finally {
      setRunning(false);
    }
  }

  async function copyAll() {
    if (!result) return;
    await navigator.clipboard.writeText(result.codes.join("\n"));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <ScanBarcode size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Retirar códigos</h2>
      </div>
      <p
        className="mb-4 text-sm font-semibold"
        style={{ color: availableCount < LOW_STOCK_THRESHOLD ? "var(--warn)" : "var(--muted)" }}
      >
        {availableCount} código(s) disponível(is) no banco
        {availableCount < LOW_STOCK_THRESHOLD ? " — estoque baixo, considere comprar mais" : ""}
      </p>

      <div className="mb-4 grid gap-3 sm:grid-cols-[2fr_1fr]">
        <div>
          <label className="mb-1 block text-xs font-medium" style={{ color: "var(--muted)" }}>
            Nome do projeto
          </label>
          <Input
            placeholder="Ex: Loja XPTO no Mercado Livre"
            value={projectName}
            onChange={(e) => setProjectName(e.target.value)}
          />
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium" style={{ color: "var(--muted)" }}>
            Quantidade
          </label>
          <Input
            type="number"
            min={1}
            placeholder="Ex: 20"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value)}
          />
        </div>
      </div>

      <Button onClick={() => setConfirmOpen(true)} disabled={!canSubmit || running}>
        Retirar códigos
      </Button>
      {error && <p className="mt-2 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}

      {result && (
        <div className="mt-5">
          {result.poolExhausted ? (
            <p className="mb-2 text-sm font-semibold" style={{ color: "var(--warn)" }}>
              {result.codes.length} de {result.requested} códigos liberados — pool esgotou. Avise o admin pra importar mais.
            </p>
          ) : (
            <p className="mb-2 text-sm font-semibold" style={{ color: "var(--ok)" }}>
              {result.codes.length} código(s) liberado(s).
            </p>
          )}
          <Textarea className="min-h-32 font-mono" readOnly value={result.codes.join("\n")} />
          <Button variant="secondary" className="mt-2" onClick={copyAll}>
            {copied ? "Copiado!" : "Copiar tudo"}
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={confirmOpen}
        title="Retirar códigos de barra"
        description={`Retirar ${parsedQuantity || 0} código(s) de barra para "${projectName.trim()}"? Essa ação não pode ser desfeita.`}
        confirmLabel="Retirar"
        busy={running}
        onConfirm={withdraw}
        onCancel={() => setConfirmOpen(false)}
      />
    </Panel>
  );
}
```

- [ ] **Step 2: Criar a página**

Crie `app/codigo-barras/page.tsx`:

```tsx
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { BarcodeWithdrawalPanel } from "@/components/BarcodeWithdrawalPanel";
import { Kicker } from "@/components/hud";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function CodigoBarrasPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isCliente(user)) redirect("/dashboard");

  const availableCount = await prisma.barcodePoolCode.count({ where: { status: "available" } });

  return (
    <AppShell role={user.role}>
      <div className="mb-6">
        <Kicker>CÓDIGO DE BARRA</Kicker>
        <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>
          Retirar códigos para uso externo
        </h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Retire uma quantidade de códigos do banco interno pra usar em um projeto fora do AutomaTruth.
        </p>
      </div>
      <BarcodeWithdrawalPanel availableCount={availableCount} />
    </AppShell>
  );
}
```

- [ ] **Step 3: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 4: Commit**

```bash
git add components/BarcodeWithdrawalPanel.tsx app/codigo-barras/page.tsx
git commit -m "feat(barcode): tela de retirada de codigo para uso externo"
```

---

### Task 4: Entrada na navegação (`AppShell.tsx`)

**Files:**
- Modify: `components/AppShell.tsx`

**Interfaces:**
- Consumes: nada novo (usa o padrão já existente de `NavItem`/`navGroupsForRole`).
- Produces: item de menu `/codigo-barras` visível pra qualquer conta interna, oculto pra cliente.

- [ ] **Step 1: Adicionar o ícone ao import**

Em `components/AppShell.tsx`, na linha do import de ícones do `lucide-react`, adicione `ScanBarcode` (ordem alfabética, entre `LogOut` e `Search`):

```ts
import { BarChart3, Bot, Boxes, Cable, ChevronRight, FileSpreadsheet, FolderKanban, HelpCircle, KeyRound, LayoutDashboard, LayoutTemplate, Link2, LogOut, ScanBarcode, Search, Settings, Tags, Users } from "lucide-react";
```

- [ ] **Step 2: Adicionar o item ao grupo "Fluxo"**

No array `navGroups`, dentro do grupo `"Fluxo"`, adicione o item logo após `"Produtos"`:

```ts
  {
    title: "Fluxo",
    items: [
      { href: "/projects", label: "Projetos", icon: FolderKanban },
      { href: "/import", label: "Importar", icon: FileSpreadsheet },
      { href: "/products", label: "Produtos", icon: Boxes },
      { href: "/codigo-barras", label: "Código de barra", icon: ScanBarcode },
      { href: "/dashboard", label: "Progresso", icon: LayoutDashboard }
    ]
  },
```

- [ ] **Step 3: Bloquear o item pra cliente em `navGroupsForRole`**

Dentro de `navGroupsForRole`, no filtro de `items`, adicione a condição ao lado das já existentes (`/robo`, `/robo-layout`, `/oportunidades`, `/clientes`):

```ts
      const items = group.items.filter((item) => {
        if (item.href === "/robo" && role === "cliente") return false;
        if (item.href === "/robo-layout" && role === "cliente") return false;
        if (item.href === "/codigo-barras" && role === "cliente") return false;
        if (item.href === "/oportunidades" && role !== "admin") return false;
        if (item.href === "/clientes" && role !== "admin") return false;
        return true;
      });
```

- [ ] **Step 4: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 5: Commit**

```bash
git add components/AppShell.tsx
git commit -m "feat(barcode): item de menu para a tela de retirada de codigo externo"
```

---

### Task 5: Entrada em "Novidades" + verificação final

**Files:**
- Modify: `lib/patch-notes.ts`

**Interfaces:**
- Consumes: nada novo.
- Produces: nada consumido por outra task — é a última.

- [ ] **Step 1: Adicionar a entrada no topo de `PATCH_NOTES`**

Em `lib/patch-notes.ts`, adicione no início do array (antes da entrada `"2026-08-13"` mais recente hoje):

```ts
  {
    date: "2026-08-14",
    title: "Retirar código de barra pra uso externo",
    description:
      "Nova aba \"Código de barra\" permite escolher uma quantidade de códigos do banco interno e liberar pra usar em um projeto fora do AutomaTruth — informando nome do projeto e quantidade antes de retirar, com os códigos prontos pra copiar e colar em outro lugar."
  },
```

- [ ] **Step 2: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 3: Rodar a suite completa**

Run: `npm test`
Expected: todos os arquivos passam, incluindo os 3 novos (`tests/product-barcode-withdraw-route.test.ts`, `tests/barcode-pool-panel-group.test.ts`) — citar a contagem final de arquivos/testes (convenção do `HANDOFF.md`).

- [ ] **Step 4: Checagem manual no navegador**

Com `npm run dev` rodando: logar como conta não-cliente, abrir `/codigo-barras` pelo menu "Fluxo", digitar um nome de projeto + quantidade, confirmar no `ConfirmDialog`, ver a lista de códigos aparecer com "Copiar tudo" funcionando (clipboard), e conferir em `/settings` que o grupo com esse nome de projeto aparece no log com `SKU -`. Se tiver conta cliente disponível, confirmar que o item de menu não aparece e que `/codigo-barras` redireciona.

- [ ] **Step 5: Commit**

```bash
git add lib/patch-notes.ts
git commit -m "docs(patch-notes): retirada de codigo de barra para uso externo"
```

---
