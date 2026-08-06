# Custo editável no cadastro e na precificação por margem - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deixar o custo do produto editável em dois lugares que hoje não têm: a tela de revisão individual do produto ("cadastro") e a grade de pré-visualização antes de gerar preço por margem (ML/TikTok/Shopee), sem depender do Bling estar configurado.

**Architecture:** Reaproveita 100% da infraestrutura já existente — `components/ManualPriceGrid.tsx` (edição de custo com salvamento automático ao sair do campo, `PUT /api/products/[id]/cost`) ganha uma prop pra esconder a coluna "Valor desejado" e passa a renderizar também no modo margem dos 3 painéis de precificação. `components/ProductSheetDataPanel.tsx` (padrão "Editar → formulário → Salvar", `POST /api/products/[id]/sheet-data`) ganha um campo Custo mirando exatamente como o campo Preço já funciona ali, com a mesma lógica de invalidação de aprovações que `/api/products/[id]/cost` já tem.

**Tech Stack:** Next.js App Router (route handlers + client components), Prisma/Postgres, TypeScript, Vitest.

## Global Constraints

- Custo continua **sempre editável** na grade (mesmo já tendo valor vindo do Bling) — nunca fica somente-leitura.
- Vale pros 3 marketplaces (ML, TikTok Shop, Shopee) — mesma mudança nos 3 painéis.
- Editar custo na tela de cadastro invalida (`status: "stale"`) `MarketplacePriceApproval` aprovadas do produto, só quando o custo de fato muda — mesma regra já usada em `/api/products/[id]/cost`.
- Sem migration — `ProductReview.cost` já é `Float?`.
- Sem teste de componente `.tsx` dedicado (sem infraestrutura de teste de componente no repo, decisão já confirmada em specs anteriores) — cobertura via `tsc --noEmit` e checagem manual/leitura.

---

### Task 1: `ManualPriceGrid.tsx` — prop `showDesiredPrice`

**Files:**
- Modify: `components/ManualPriceGrid.tsx`

**Interfaces:**
- Consumes: nada novo.
- Produces: `ManualPriceGrid` ganha prop opcional `showDesiredPrice?: boolean` (default `true` — comportamento atual preservado). Quando `false`, a coluna "Valor desejado (líquido)" (cabeçalho + célula de input) não renderiza. A coluna "Custo" continua idêntica nos dois casos.

- [ ] **Step 1: Implementar a prop**

Em `components/ManualPriceGrid.tsx`, troque a assinatura da função:

```tsx
export function ManualPriceGrid({
  products,
  prices,
  focusedProductId = null,
  onChange
}: {
  products: ManualPriceGridProduct[];
  prices: Record<string, string>;
  focusedProductId?: string | null;
  onChange: (productId: string, value: string) => void;
}) {
```

por:

```tsx
export function ManualPriceGrid({
  products,
  prices,
  focusedProductId = null,
  onChange,
  showDesiredPrice = true
}: {
  products: ManualPriceGridProduct[];
  prices: Record<string, string>;
  focusedProductId?: string | null;
  onChange: (productId: string, value: string) => void;
  showDesiredPrice?: boolean;
}) {
```

Troque o cabeçalho da tabela:

```tsx
        <thead style={{ background: "var(--panel-inset)" }}>
          <tr>
            <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Produto / SKU</th>
            <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Custo</th>
            <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Valor desejado (líquido)</th>
          </tr>
        </thead>
```

por:

```tsx
        <thead style={{ background: "var(--panel-inset)" }}>
          <tr>
            <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Produto / SKU</th>
            <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Custo</th>
            {showDesiredPrice && (
              <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Valor desejado (líquido)</th>
            )}
          </tr>
        </thead>
```

Troque a célula de "Valor desejado" dentro do `<tbody>` (mantendo a célula de Custo acima dela intocada):

```tsx
              <td className="px-3 py-2">
                <Input
                  aria-label={`Valor desejado de ${product.name}`}
                  className="h-9 w-32 tabular-nums"
                  inputMode="decimal"
                  value={
                    prices[product.id] ??
                    (product.defaultPrice != null ? String(product.defaultPrice) : "")
                  }
                  onChange={(event) => onChange(product.id, event.target.value)}
                />
              </td>
```

por:

```tsx
              {showDesiredPrice && (
                <td className="px-3 py-2">
                  <Input
                    aria-label={`Valor desejado de ${product.name}`}
                    className="h-9 w-32 tabular-nums"
                    inputMode="decimal"
                    value={
                      prices[product.id] ??
                      (product.defaultPrice != null ? String(product.defaultPrice) : "")
                    }
                    onChange={(event) => onChange(product.id, event.target.value)}
                  />
                </td>
              )}
```

Não mude mais nada no arquivo (`saveCost`, o `useEffect` de foco, `parseBrazilianCost`, a coluna Custo em si continuam exatamente como estão).

- [ ] **Step 2: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 3: Checagem manual**

Releia o componente e confirme: com `showDesiredPrice` omitido (ou `true`), a tabela renderiza exatamente como hoje (3 colunas). Com `showDesiredPrice={false}`, a tabela tem só 2 colunas (Produto/SKU, Custo) — nenhum `<td>`/`<th>` órfão quebrando o alinhamento da tabela (o número de `<th>` no `<thead>` bate com o número de `<td>` em cada `<tr>` do `<tbody>` nos dois casos).

- [ ] **Step 4: Commit**

```bash
git add components/ManualPriceGrid.tsx
git commit -m "feat(pricing): ManualPriceGrid ganha prop showDesiredPrice pra reaproveitar no modo margem"
```

---

### Task 2: 3 painéis de precificação — grade também no modo margem

**Files:**
- Modify: `components/MlPricingPanel.tsx:224-231`
- Modify: `components/TikTokPricingPanel.tsx:177-183`
- Modify: `components/ShopeePricingPanel.tsx:365-371`

**Interfaces:**
- Consumes: `ManualPriceGrid`'s `showDesiredPrice` prop (Task 1).
- Produces: nenhuma interface nova — só onde o componente é renderizado.

- [ ] **Step 1: `MlPricingPanel.tsx`**

Troque:

```tsx
      {mode === "manual" && (
        <ManualPriceGrid
          products={manualPricingProducts}
          prices={manualPrices}
          focusedProductId={focusedProductId}
          onChange={(productId, value) => setManualPrices((current) => ({ ...current, [productId]: value }))}
        />
      )}
```

por:

```tsx
      {(mode === "manual" || mode === "margin") && (
        <ManualPriceGrid
          products={manualPricingProducts}
          prices={manualPrices}
          focusedProductId={focusedProductId}
          onChange={(productId, value) => setManualPrices((current) => ({ ...current, [productId]: value }))}
          showDesiredPrice={mode === "manual"}
        />
      )}
```

- [ ] **Step 2: `TikTokPricingPanel.tsx`**

Troque:

```tsx
      {mode === "manual" && (
        <ManualPriceGrid
          products={manualPricingProducts}
          prices={manualPrices}
          onChange={(productId, value) => setManualPrices((current) => ({ ...current, [productId]: value }))}
        />
      )}
```

por:

```tsx
      {(mode === "manual" || mode === "margin") && (
        <ManualPriceGrid
          products={manualPricingProducts}
          prices={manualPrices}
          onChange={(productId, value) => setManualPrices((current) => ({ ...current, [productId]: value }))}
          showDesiredPrice={mode === "manual"}
        />
      )}
```

(este painel não passa `focusedProductId` — só ML tem o recurso de handoff de finalista; não adicione essa prop aqui.)

- [ ] **Step 3: `ShopeePricingPanel.tsx`**

Troque:

```tsx
      {mode === "manual" && (
        <ManualPriceGrid
          products={manualPricingProducts}
          prices={manualPrices}
          onChange={(productId, value) => setManualPrices((current) => ({ ...current, [productId]: value }))}
        />
      )}
```

por:

```tsx
      {(mode === "manual" || mode === "margin") && (
        <ManualPriceGrid
          products={manualPricingProducts}
          prices={manualPrices}
          onChange={(productId, value) => setManualPrices((current) => ({ ...current, [productId]: value }))}
          showDesiredPrice={mode === "manual"}
        />
      )}
```

(mesma observação do Step 2 — sem `focusedProductId` aqui.)

- [ ] **Step 4: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 5: Rodar a suíte completa (regressão)**

Run: `npx vitest run`
Expected: nenhuma regressão. Confirmado por leitura prévia de `tests/pricing-marketplace-ui.test.ts` (que renderiza esses 3 painéis via `react-dom/client`): não existe hoje nenhuma asserção sobre `ManualPriceGrid`/coluna de Custo estar **ausente** em modo margem — só um comentário mencionando o reaproveitamento do componente pela Shopee (linha ~1150). Nenhum teste deveria quebrar por causa desta task; se algum quebrar mesmo assim, leia a mensagem de falha com atenção antes de alterar qualquer teste (pode ser um efeito colateral real, não só uma asserção desatualizada).

- [ ] **Step 6: Checagem manual**

Releia os 3 arquivos e confirme visualmente (ou via `npm run dev` se disponível nesta sessão, abrindo `/precificacao` com um projeto de cada marketplace): no modo "Por margem", a grade aparece com Produto/SKU + Custo editável, sem a coluna de valor desejado; no modo "Por valor desejado", continua exatamente como já era (3 colunas). O botão "Gerar precificação" continua funcionando nos dois modos, sem mudança de payload.

- [ ] **Step 7: Commit**

```bash
git add components/MlPricingPanel.tsx components/TikTokPricingPanel.tsx components/ShopeePricingPanel.tsx
git commit -m "feat(pricing): grade de custo tambem aparece no modo margem (ML/TikTok/Shopee)"
```

(se o Step 5 exigiu ajustar algum teste existente em `tests/pricing-marketplace-ui.test.ts`, inclua esse arquivo no `git add` também.)

---

### Task 3: `app/api/products/[id]/sheet-data/route.ts` — branch de custo + invalidação de aprovações

**Files:**
- Modify: `app/api/products/[id]/sheet-data/route.ts`
- Test: novo arquivo `tests/product-sheet-data-route.test.ts`

**Interfaces:**
- Consumes: nada novo.
- Produces: a rota `POST /api/products/[id]/sheet-data` passa a aceitar `body.cost` (mesmo formato BR de `body.price`), gravando `ProductReview.cost` + `rawSpreadsheetData.Custo`, e invalidando `MarketplacePriceApproval` aprovadas do produto quando o custo muda.

- [ ] **Step 1: Escrever os testes que falham**

Crie `tests/product-sheet-data-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const {
  productReviewFindUnique,
  projectFindUnique,
  productReviewUpdate,
  approvalUpdateMany,
  transaction
} = vi.hoisted(() => ({
  productReviewFindUnique: vi.fn(),
  projectFindUnique: vi.fn(),
  productReviewUpdate: vi.fn(),
  approvalUpdateMany: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productReviewFindUnique, update: productReviewUpdate },
    project: { findUnique: projectFindUnique },
    marketplacePriceApproval: { updateMany: approvalUpdateMany },
    $transaction: transaction
  }
}));

import { POST } from "@/app/api/products/[id]/sheet-data/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto" };
const baseProductReview = {
  id: "review-1",
  projectId: "project-1",
  originalName: "Produto teste",
  cost: 45.79,
  rawSpreadsheetData: JSON.stringify({ Custo: 45.79, Outro: "valor" })
};

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/products/review-1/sheet-data", {
    method: "POST",
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  productReviewFindUnique.mockReset();
  projectFindUnique.mockReset();
  productReviewUpdate.mockReset();
  approvalUpdateMany.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    productReview: { update: productReviewUpdate },
    marketplacePriceApproval: { updateMany: approvalUpdateMany }
  }));

  vi.mocked(getSessionUser).mockResolvedValue(user as never);
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  projectFindUnique.mockResolvedValue(project);
});

describe("POST /api/products/[id]/sheet-data - campo cost", () => {
  it("aceita custo em formato BR, grava a coluna + rawSpreadsheetData.Custo", async () => {
    productReviewFindUnique.mockResolvedValue(baseProductReview);

    const response = await POST(request({ cost: "48,50" }), {
      params: Promise.resolve({ id: "review-1" })
    });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true });
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: expect.objectContaining({
        cost: 48.5,
        rawSpreadsheetData: JSON.stringify({ Custo: 48.5, Outro: "valor" })
      })
    });
  });

  it("custo mudou -> invalida aprovacoes aprovadas do produto", async () => {
    productReviewFindUnique.mockResolvedValue(baseProductReview);

    await POST(request({ cost: 48.5 }), {
      params: Promise.resolve({ id: "review-1" })
    });

    expect(approvalUpdateMany).toHaveBeenCalledWith({
      where: { productReviewId: "review-1", status: "approved" },
      data: { status: "stale", invalidatedAt: expect.any(Date) }
    });
  });

  it("custo igual ao atual -> nao invalida aprovacoes", async () => {
    productReviewFindUnique.mockResolvedValue(baseProductReview);

    await POST(request({ cost: 45.79 }), {
      params: Promise.resolve({ id: "review-1" })
    });

    expect(approvalUpdateMany).not.toHaveBeenCalled();
    expect(productReviewUpdate).toHaveBeenCalled();
  });

  it("campo que nao e cost (ex: price) continua sem invalidar aprovacoes", async () => {
    productReviewFindUnique.mockResolvedValue(baseProductReview);

    await POST(request({ price: "199,90" }), {
      params: Promise.resolve({ id: "review-1" })
    });

    expect(approvalUpdateMany).not.toHaveBeenCalled();
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: expect.objectContaining({ price: 199.9 })
    });
  });

  it("sem campo cost no body -> nao mexe no custo nem invalida nada", async () => {
    productReviewFindUnique.mockResolvedValue(baseProductReview);

    await POST(request({ originalName: "Novo nome" }), {
      params: Promise.resolve({ id: "review-1" })
    });

    expect(approvalUpdateMany).not.toHaveBeenCalled();
    const [call] = productReviewUpdate.mock.calls;
    expect(call[0].data).not.toHaveProperty("cost");
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falham**

Run: `npx vitest run tests/product-sheet-data-route.test.ts`
Expected: FAIL nos 3 primeiros testes (o campo `cost` ainda não existe na rota; `productReviewUpdate` é chamado direto, sem `transaction`, então `approvalUpdateMany` nunca é invocado do jeito que os testes esperam). Os 2 últimos ("campo que nao e cost" e "sem campo cost") já devem passar hoje (comportamento atual, regressão).

- [ ] **Step 3: Implementar o branch de `cost` com invalidação**

Em `app/api/products/[id]/sheet-data/route.ts`, adicione o import de `prisma` já existente não muda, mas você precisa envolver a escrita final numa transação condicional. Troque o final do arquivo (a partir de `if (has("price"))`, mantendo os branches de `stock` até `descricaoCliente` intactos no meio):

```ts
  if (has("price")) { data.price = parseBrazilianNumber(body.price); sheet["Preço"] = str(body.price); }
  if (has("stock")) { data.stock = parseInteger(body.stock); sheet.Estoque = str(body.stock); }
  if (has("pesoLiquido")) sheet.PesoLiquido = str(body.pesoLiquido);
  if (has("pesoBruto")) sheet.PesoBruto = str(body.pesoBruto);
  if (has("largura")) sheet.Largura = str(body.largura);
  if (has("altura")) sheet.Altura = str(body.altura);
  if (has("profundidade")) sheet.Profundidade = str(body.profundidade);
  if (has("grupo")) sheet.Grupo = str(body.grupo);
  if (has("descricaoCliente")) sheet.DescricaoCliente = str(body.descricaoCliente);

  data.rawSpreadsheetData = toJsonString(sheet);
  await prisma.productReview.update({ where: { id }, data });

  return NextResponse.json({ ok: true });
}
```

por:

```ts
  if (has("price")) { data.price = parseBrazilianNumber(body.price); sheet["Preço"] = str(body.price); }
  if (has("stock")) { data.stock = parseInteger(body.stock); sheet.Estoque = str(body.stock); }
  if (has("pesoLiquido")) sheet.PesoLiquido = str(body.pesoLiquido);
  if (has("pesoBruto")) sheet.PesoBruto = str(body.pesoBruto);
  if (has("largura")) sheet.Largura = str(body.largura);
  if (has("altura")) sheet.Altura = str(body.altura);
  if (has("profundidade")) sheet.Profundidade = str(body.profundidade);
  if (has("grupo")) sheet.Grupo = str(body.grupo);
  if (has("descricaoCliente")) sheet.DescricaoCliente = str(body.descricaoCliente);

  // Custo e o unico campo desta rota que precisa invalidar aprovacoes de
  // preco aprovadas - foram calculadas com o custo antigo. Os demais campos
  // (nome, preco de venda, peso, etc.) nao afetam a conta de margem/recebivel
  // e continuam sem esse efeito colateral.
  let costChanged = false;
  if (has("cost")) {
    const newCost = parseBrazilianNumber(body.cost);
    costChanged = product.cost !== newCost;
    data.cost = newCost;
    sheet.Custo = str(body.cost);
  }

  data.rawSpreadsheetData = toJsonString(sheet);

  await prisma.$transaction(async (database) => {
    await database.productReview.update({ where: { id }, data });
    if (costChanged) {
      await database.marketplacePriceApproval.updateMany({
        where: { productReviewId: id, status: "approved" },
        data: { status: "stale", invalidatedAt: new Date() }
      });
    }
  });

  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 4: Rodar e confirmar que os testes passam**

Run: `npx vitest run tests/product-sheet-data-route.test.ts`
Expected: todos os 5 testes passam.

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Rodar a suíte completa**

Run: `npx vitest run`
Expected: nenhuma regressão em nenhum outro arquivo (essa rota é usada só por `ProductSheetDataPanel.tsx`, que ainda não manda `cost` nesta task — o comportamento pra quem já usa a rota hoje continua idêntico).

- [ ] **Step 7: Commit**

```bash
git add app/api/products/[id]/sheet-data/route.ts tests/product-sheet-data-route.test.ts
git commit -m "feat(products): rota sheet-data aceita custo, invalida aprovacoes quando muda"
```

---

### Task 4: `ProductSheetDataPanel.tsx` — campo "Custo (R$)"

**Files:**
- Modify: `components/ProductSheetDataPanel.tsx`

**Interfaces:**
- Consumes: `POST /api/products/[id]/sheet-data` com campo `cost` (Task 3).
- Produces: nenhuma interface nova — só UI.

- [ ] **Step 1: Adicionar `cost` ao estado do formulário**

Troque:

```tsx
  const [form, setForm] = useState(() => ({
    originalName: product.originalName ?? "",
    sku: product.sku ?? "",
    gtin: product.gtin ?? "",
    brand: product.brand ?? "",
    price: product.price != null ? String(product.price) : "",
    stock: product.stock != null ? String(product.stock) : "",
    ncm: product.ncm ?? "",
    pesoLiquido,
    pesoBruto,
    largura,
    altura,
    profundidade,
    grupo: String(raw.Grupo ?? ""),
    descricaoCliente: String(raw.DescricaoCliente ?? "")
  }));
```

por:

```tsx
  const [form, setForm] = useState(() => ({
    originalName: product.originalName ?? "",
    sku: product.sku ?? "",
    gtin: product.gtin ?? "",
    brand: product.brand ?? "",
    price: product.price != null ? String(product.price) : "",
    cost: product.cost != null ? String(product.cost) : "",
    stock: product.stock != null ? String(product.stock) : "",
    ncm: product.ncm ?? "",
    pesoLiquido,
    pesoBruto,
    largura,
    altura,
    profundidade,
    grupo: String(raw.Grupo ?? ""),
    descricaoCliente: String(raw.DescricaoCliente ?? "")
  }));
```

- [ ] **Step 2: Adicionar o campo no formulário de edição**

Troque:

```tsx
            <Field label="Preço (R$)"><Input className="tabular-nums" value={form.price} onChange={(e) => set("price", e.target.value)} placeholder="99,90" /></Field>
            <Field label="Estoque"><Input className="tabular-nums" value={form.stock} onChange={(e) => set("stock", e.target.value)} /></Field>
```

por:

```tsx
            <Field label="Preço (R$)"><Input className="tabular-nums" value={form.price} onChange={(e) => set("price", e.target.value)} placeholder="99,90" /></Field>
            <Field label="Custo (R$)"><Input className="tabular-nums" value={form.cost} onChange={(e) => set("cost", e.target.value)} placeholder="59,90" /></Field>
            <Field label="Estoque"><Input className="tabular-nums" value={form.stock} onChange={(e) => set("stock", e.target.value)} /></Field>
```

- [ ] **Step 3: Adicionar o campo na lista de leitura**

Troque:

```tsx
  const fields: Array<[string, unknown, boolean?]> = [
    ["Nome original", product.originalName],
    ["Código/SKU", product.sku, true],
    ["GTIN", product.gtin, true],
    ["Marca", product.brand],
    ["Preço", money(product.price)],
    ["Estoque", product.stock],
```

por:

```tsx
  const fields: Array<[string, unknown, boolean?]> = [
    ["Nome original", product.originalName],
    ["Código/SKU", product.sku, true],
    ["GTIN", product.gtin, true],
    ["Marca", product.brand],
    ["Preço", money(product.price)],
    ["Custo", money(product.cost)],
    ["Estoque", product.stock],
```

Não mude mais nada no arquivo — `save()` já envia `form` inteiro (agora incluindo `cost`) pro `POST` existente, sem precisar de nenhuma mudança na função de salvar.

- [ ] **Step 4: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 5: Checagem manual**

Releia o componente e confirme: modo leitura mostra "Custo" logo depois de "Preço" na lista `<dl>`, formatado com `money()` (mesmo padrão de Preço), mostrando "-" quando `product.cost` é `null` (mesmo comportamento que os outros campos vazios já têm). Modo edição mostra o campo "Custo (R$)" logo depois de "Preço (R$)" no grid 2 colunas, mesmo estilo de input. Se `npm run dev` estiver disponível nesta sessão, abra a página de um produto (`/products/[id]`), clique "Editar", confirme que o campo aparece e que salvar funciona; se não for possível testar ao vivo, deixe essa checagem anotada pro usuário confirmar depois do deploy.

- [ ] **Step 6: Commit**

```bash
git add components/ProductSheetDataPanel.tsx
git commit -m "feat(products): campo Custo editavel na tela de revisao do produto"
```

---

### Task 5: Verificação final

**Files:** nenhum arquivo novo — task de verificação.

- [ ] **Step 1: Rodar a suíte de testes completa**

Run: `npx vitest run`
Expected: todos os testes passam — nenhuma regressão em nenhum arquivo tocado por este plano nem em nenhum outro.

- [ ] **Step 2: Checar tipos do projeto inteiro**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 3: Revisão manual — checklist do spec**

Confirme lendo o diff acumulado que:
- A grade de custo aparece nos 3 marketplaces (ML/TikTok/Shopee) tanto no modo margem quanto no modo valor desejado, sempre editável.
- No modo margem a coluna "Valor desejado" não aparece; no modo manual continua igual a antes.
- A tela de revisão individual do produto mostra e permite editar "Custo (R$)", gravando `ProductReview.cost` + `rawSpreadsheetData.Custo`.
- Editar custo ali invalida aprovações aprovadas quando o valor muda, e não invalida quando salva o mesmo valor ou quando edita outro campo.
- Nenhuma migration foi criada.

Nenhum commit adicional necessário — é a checagem final antes do merge (a cargo de `finishing-a-development-branch`).
