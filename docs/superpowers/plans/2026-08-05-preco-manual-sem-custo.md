# Preço manual sem exigir custo (ML, TikTok Shop, Shopee) - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No modo "preço manual" da geração de preços (Mercado Livre, TikTok Shop, Shopee), um produto sem custo cadastrado deixa de ser bloqueado/pulado — o preço, as taxas e "você recebe" continuam calculados normalmente; só lucro e margem ficam indisponíveis ("—") até o usuário informar um custo real (que pode editar direto na grade de preço manual, com salvamento automático).

**Architecture:** As 3 rotas de geração (`generate-ml-prices`, `generate-tiktok-prices`, `generate-shopee-prices`) passam a só bloquear por falta de custo quando `mode !== "manual"` — no modo manual, custo ausente vira `cost: null` persistido (nunca um valor fake), e a única trava que continua é a de preço manual ausente. O motor de cálculo compartilhado (`lib/ml-pricing-scenarios.ts`, `lib/tiktok-pricing.ts`, `lib/shopee-pricing.ts`) **não muda** — continua exigindo `cost: number`; as rotas simplesmente evitam chamá-lo com custo ausente no jeito que já causava erro antes, e no ML especificamente `evaluateMlPricingMatrix`/`quoteMlPricingMatrix` já recebem `cost` só depois do gate, então o gate condicional é suficiente. `lib/pricing-decision-view.ts` (tela de resultado do ML) já trata `cost: null` corretamente — ganha só um teste de regressão. As tabelas de resultado do TikTok e Shopee (`components/TikTokPricingTable.tsx`, `components/ShopeePricingTable.tsx`) têm uma função `persistedPresentation` que hoje descarta a linha inteira quando falta custo — passa a zerar só lucro/margem. Por fim, `components/ManualPriceGrid.tsx` ganha uma coluna "Custo" editável (nova rota `app/api/products/[id]/cost/route.ts`, resolvendo direto por `productReviewId` já que a grade roda antes de existir qualquer `PricingProductResult`).

**Tech Stack:** Next.js App Router (route handlers + client components), Prisma/Postgres, TypeScript, Vitest.

## Global Constraints

- Vale pros 3 marketplaces: Mercado Livre, TikTok Shop e Shopee — nenhum é tratado diferente dos outros.
- Modo "por margem" continua exigindo custo normalmente, comportamento IDÊNTICO ao atual (regressão coberta por teste em cada rota).
- Modo manual com custo ausente: `cost` persistido vira `null` — NUNCA um valor fake tipo `0`.
- No modo manual, a única checagem que ainda bloqueia é preço manual ausente (`manualPrice == null || manualPrice <= 0`) — já existe, não muda.
- Quando custo ausente: preço, taxas e "você recebe" continuam calculados e exibidos normalmente; só lucro e margem viram `null`/"—".
- `PricingProductResult.cost` já é `Float?` (nullable) no schema — sem migration.
- Editar o campo "Custo" na grade de preço manual persiste como o custo OFICIAL do produto (mesmo campo usado em qualquer outro lugar do app, inclusive export pro Bling) — grava `ProductReview.cost` E `rawSpreadsheetData.Custo`.
- Salvamento do custo editado na grade: automático ao sair do campo (`onBlur`), sem esperar o botão "Gerar preços".
- Editar custo invalida (`status: "stale"`) qualquer `MarketplacePriceApproval` já aprovada do produto, mas só quando o custo de fato mudou (evita ruído em salvar sem alterar nada) — mesmo padrão de `/api/pricing/results/[id]/cost`.
- Fora do escopo: tornar `cost` opcional no tipo compartilhado do motor de cálculo; editar custo em qualquer tela além da grade de preço manual (as tabelas de resultado já têm isso, não muda); mudar como o modo "por margem" trata custo ausente.

---

### Task 1: Rota `generate-ml-prices` — gate de custo condicional ao modo

**Files:**
- Modify: `app/api/projects/[id]/generate-ml-prices/route.ts` (gate ~linhas 173-193, chamada a `calculatePricingForRow` ~linhas 256-263, montagem de `matrix`/`persistedScenarios` ~linhas 272-302)
- Modify: `lib/pricing-engine.ts` (opção `allowMissingCost` em `PricingCalculationOptions`, guard ~linhas 93-99, `basePrice` ~linha 101, `scenarioInput.cost` ~linha 183)
- Test: `tests/generate-ml-prices-route.test.ts` (arquivo já existe — adicionar casos novos, sem tocar nos existentes)
- Test: `tests/pricing-engine-catalog-resolution.test.ts` (arquivo já existe — adicionar casos novos, sem tocar nos existentes)

**Interfaces:**
- Consumes: nada novo (usa `readProductCost`, `mode`, `manualPrices` já existentes na função `processRun`).
- Produces: `PricingCalculationOptions.allowMissingCost?: boolean` (novo campo opcional, `lib/pricing-engine.ts`) — `calculatePricingForRow` passa a aceitar custo ausente quando `true`, continuando a resolver categoria/concorrentes. O comportamento de `PricingProductResult.cost` passa a poder ser `null` quando `mode === "manual"`.

- [ ] **Step 1: Ler o teste existente pra confirmar o formato de asserção usado nesta rota**

Abra `tests/generate-ml-prices-route.test.ts` e localize o teste que cobre "produto sem custo" (gera um `PricingProductResult` com `status: "error"`). Vai servir de modelo pro novo teste do modo manual.

- [ ] **Step 2: Escrever o teste que falha — modo manual com custo ausente não é mais bloqueado**

Adicione ao final do `describe` principal (mesmo arquivo, reaproveitando os mocks já configurados no `beforeEach`):

```ts
  it("modo manual: produto sem custo NAO e mais bloqueado, desde que tenha preco manual valido", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    productFindMany.mockResolvedValue([{
      id: "sem-custo-manual",
      sku: "SEM-CUSTO-MANUAL",
      gtin: null,
      originalName: "Produto sem custo, preco manual",
      price: 90,
      rawSpreadsheetData: JSON.stringify({ Custo: "" }),
      pricingListingTypeId: null,
      pricingBuyerFreeShipping: null,
      decisions: []
    }]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(
      request({ mode: "manual", manualPrices: { "sem-custo-manual": 79.9 } }),
      { params: Promise.resolve({ id: "proj1" }) }
    );
    // processRun roda em background (nao aguardado pelo POST) - aguarda os
    // microtasks pendentes antes de checar os efeitos.
    await new Promise((resolve) => setImmediate(resolve));

    expect(pricingProductResultCreate).not.toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          error: "Sem custo valido. Defina o custo do produto no Bling antes de gerar o preco."
        })
      })
    );
  });

  it("modo margem: custo ausente continua bloqueando (regressao)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    productFindMany.mockResolvedValue([{
      id: "sem-custo-margem",
      sku: "SEM-CUSTO-MARGEM",
      gtin: null,
      originalName: "Produto sem custo, modo margem",
      price: 90,
      rawSpreadsheetData: JSON.stringify({ Custo: "" }),
      pricingListingTypeId: null,
      pricingBuyerFreeShipping: null,
      decisions: []
    }]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    await POST(
      request({ mode: "margin", marginPercent: 20 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );
    await new Promise((resolve) => setImmediate(resolve));

    expect(pricingProductResultCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          productReviewId: "sem-custo-margem",
          error: "Sem custo valido. Defina o custo do produto no Bling antes de gerar o preco.",
          status: "error"
        })
      })
    );
  });
```

Se o mock `productReviewUpdate` não existir ainda neste arquivo de teste, adicione-o ao `vi.hoisted` e ao mock de `@/lib/prisma` (`productReview: { update: productReviewUpdate }`) e ao `beforeEach` (`productReviewUpdate.mockReset()`), copiando o padrão dos outros mocks já presentes no arquivo.

- [ ] **Step 3: Rodar os dois testes novos e confirmar que falham**

Run: `npx vitest run tests/generate-ml-prices-route.test.ts -t "modo manual: produto sem custo"`
Expected: FAIL (a rota hoje bloqueia produto sem custo independente do modo).

Run: `npx vitest run tests/generate-ml-prices-route.test.ts -t "modo margem: custo ausente continua bloqueando"`
Expected: PASS já hoje (é regressão do comportamento atual — serve só pra travar contra quebra futura).

- [ ] **Step 4: Implementar o gate condicional**

Em `app/api/projects/[id]/generate-ml-prices/route.ts`, dentro de `processRun`, troque o bloco (linhas ~173-193):

```ts
        const raw = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
        const cost = readProductCost(raw);
        if (cost == null || cost <= 0) {
          skipped++;
          // Sem custo nao pode ser precificado, mas ainda precisa aparecer na
          // revisao (como erro) - senao o produto some da lista sem
          // explicacao, parecendo que so produtos-pai foram processados.
          await prisma.pricingProductResult.create({
            data: {
              pricingRunId: runId,
              productReviewId: product.id,
              sku: product.sku,
              productName: product.originalName,
              cost,
              currentPrice: product.price,
              error: "Sem custo valido. Defina o custo do produto no Bling antes de gerar o preco.",
              status: "error"
            }
          });
          return;
        }
```

por:

```ts
        const raw = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
        const cost = readProductCost(raw);
        if (mode !== "manual" && (cost == null || cost <= 0)) {
          skipped++;
          // Sem custo nao pode ser precificado no modo margem (ele calcula o
          // preco a partir do custo), mas ainda precisa aparecer na revisao
          // (como erro) - senao o produto some da lista sem explicacao.
          await prisma.pricingProductResult.create({
            data: {
              pricingRunId: runId,
              productReviewId: product.id,
              sku: product.sku,
              productName: product.originalName,
              cost,
              currentPrice: product.price,
              error: "Sem custo valido. Defina o custo do produto no Bling antes de gerar o preco.",
              status: "error"
            }
          });
          return;
        }
```

Isso deixa `cost` como `number | null` daí em diante dentro do bloco — no modo manual, o restante da função já usa `cost` só como argumento de `evaluateMlPricingMatrix`/`quoteMlPricingMatrix` (que exigem `number`), então o próximo passo trata isso.

**Achado importante durante o detalhamento deste plano** (não estava no spec original): o gate do Step 4 sozinho NÃO é suficiente pro ML. `calculatePricingForRow` (`lib/pricing-engine.ts:97-99`) — chamada logo abaixo, na mesma função, ANTES de `evaluateMlPricingMatrix`/`quoteMlPricingMatrix` — tem sua PRÓPRIA trava independente: `if (normalized.cost === null) return errorResult(...)`. Essa função resolve categoria/concorrentes (não só preço), e essa trava roda mesmo se a rota já permitiu `cost == null` passar do Step 4 — sem tratar isso, todo produto sem custo em modo manual continuaria virando `status: "error"` com "sem custo válido", exatamente o bug que este plano existe pra resolver. Os Steps 5-8 a seguir cobrem isso.

- [ ] **Step 5: `lib/pricing-engine.ts` — escrever o teste que falha pra `allowMissingCost`**

Abra `tests/pricing-engine-catalog-resolution.test.ts` e confira o padrão de mocks já usado (`mockPricingFeeLookup()`, `officialScenario(...)`, describe "calculatePricingForRow com concorrentes curados"). Adicione ao final do arquivo:

```ts
describe("calculatePricingForRow com allowMissingCost (preco manual sem custo)", () => {
  const rowSemCusto = {
    "Nome do Produto": "Produto sem custo",
    Custo: "",
    "Preço Atual": 100,
    "Categoria ML": "MLB123"
  };

  it("sem allowMissingCost: custo ausente continua retornando erro (regressao)", async () => {
    mockPricingFeeLookup();

    const result = await calculatePricingForRow(rowSemCusto, null, "pr1", {
      curatedCompetitors: [],
      suppressAutomaticCompetitors: true
    });

    expect(result.status).toBe("error");
    expect(result.error).toContain("sem custo valido");
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("com allowMissingCost: custo ausente NAO bloqueia - resolve categoria/concorrentes normalmente", async () => {
    mockPricingFeeLookup();

    const result = await calculatePricingForRow(rowSemCusto, null, "pr1", {
      curatedCompetitors: [{ mlItemId: "MLB1", title: "Concorrente", price: 90, isValidForPricing: true }],
      suppressAutomaticCompetitors: true,
      allowMissingCost: true
    });

    expect(result.cost).toBeNull();
    expect(result.competitors).toEqual([expect.objectContaining({ mlItemId: "MLB1", price: 90 })]);
    expect(calculateMlPricingScenario).toHaveBeenCalledWith(expect.objectContaining({ cost: 0 }));
  });
});
```

- [ ] **Step 6: Rodar e confirmar que o segundo teste falha**

Run: `npx vitest run tests/pricing-engine-catalog-resolution.test.ts -t "allowMissingCost"`
Expected: o primeiro teste ("sem allowMissingCost") PASSA já hoje (regressão). O segundo ("com allowMissingCost") FALHA — a opção não existe ainda, então o resultado vem com `status: "error"` mesmo pedindo `allowMissingCost: true`.

- [ ] **Step 7: Implementar `allowMissingCost` em `lib/pricing-engine.ts`**

Troque a declaração de `PricingCalculationOptions` (linhas ~67-75):

```ts
export type PricingCalculationOptions = {
  curatedCompetitors?: PricingCompetitorInput[];
  suppressAutomaticCompetitors?: boolean;
  packageDefaults?: Partial<MlPackageDimensions>;
  resolvedCategory?: {
    categoryId: string | null;
    categoryName: string | null;
  };
};
```

por:

```ts
export type PricingCalculationOptions = {
  curatedCompetitors?: PricingCompetitorInput[];
  suppressAutomaticCompetitors?: boolean;
  packageDefaults?: Partial<MlPackageDimensions>;
  resolvedCategory?: {
    categoryId: string | null;
    categoryName: string | null;
  };
  // Preco manual: o preco final vem digitado (nao calculado a partir de
  // custo/margem), entao custo ausente nao deve impedir a resolucao de
  // categoria/concorrentes. So pula a validacao de custo obrigatorio - a
  // cotacao oficial de preco desta funcao roda com cost=0 so como valor
  // tecnico (ver Step 7 abaixo), nunca persistido como custo real.
  allowMissingCost?: boolean;
};
```

Troque o guard (linhas ~93-99):

```ts
  const normalized = normalizePricingRow(row);
  if (!normalized.productName) {
    return errorResult(row, "Produto sem nome.");
  }
  if (normalized.cost === null) {
    return errorResult(row, `Produto "${normalized.productName}" sem custo valido.`);
  }
```

por:

```ts
  const normalized = normalizePricingRow(row);
  if (!normalized.productName) {
    return errorResult(row, "Produto sem nome.");
  }
  if (normalized.cost === null && !options?.allowMissingCost) {
    return errorResult(row, `Produto "${normalized.productName}" sem custo valido.`);
  }
```

Troque o cálculo de `basePrice` (linha ~101):

```ts
  const basePrice = normalized.currentPrice ?? Math.max(normalized.cost * 2, 10);
```

por:

```ts
  const basePrice = normalized.currentPrice ??
    (normalized.cost != null ? Math.max(normalized.cost * 2, 10) : 10);
```

Troque `scenarioInput` (linhas ~179-190) só no campo `cost`:

```ts
  const scenarioInput = {
    categoryId: categoryId ?? "",
    listingTypeId: normalized.listingTypeId,
    initialPrice: basePrice,
    cost: normalized.cost,
    desiredMarginPercent: normalized.desiredMarginPercent ?? 0,
```

por:

```ts
  const scenarioInput = {
    categoryId: categoryId ?? "",
    listingTypeId: normalized.listingTypeId,
    initialPrice: basePrice,
    // calculateMlPricingScenario exige cost:number - com allowMissingCost e
    // custo ausente, usa 0 so pra rodar a cotacao oficial de preco/frete
    // (que este calculo interno faz, mas o modo manual da rota substitui
    // pelo resultado de evaluateMlPricingMatrix de qualquer forma - ver
    // Task 1 Step 9). O custo REAL (possivelmente null) e o que retorna em
    // `cost: normalized.cost` no fim desta funcao (linha ~214), intocado.
    cost: normalized.cost ?? 0,
    desiredMarginPercent: normalized.desiredMarginPercent ?? 0,
```

Não mude a linha de retorno `cost: normalized.cost` (~linha 214) - ela já reflete o valor real (`null` quando ausente), independente do `?? 0` usado só internamente pro cálculo acima.

- [ ] **Step 8: Rodar os testes de `pricing-engine.ts` e confirmar que passam**

Run: `npx vitest run tests/pricing-engine-catalog-resolution.test.ts`
Expected: todos os testes passam, incluindo os dois novos e os já existentes (regressão).

- [ ] **Step 9: Ajustar a rota — passar `allowMissingCost` e não deixar `cost` fake contaminar o lucro persistido dos cenários**

Mais abaixo na mesma função `processRun`, o bloco que chama `calculatePricingForRow` (linhas ~256-263) precisa passar a nova opção. Troque:

```ts
          const result = await calculatePricingForRow(row, null, product.id, {
            curatedCompetitors,
            suppressAutomaticCompetitors: true,
            resolvedCategory: {
              categoryId: resolution.categoryId,
              categoryName: resolution.categoryName
            }
          });
```

por:

```ts
          const result = await calculatePricingForRow(row, null, product.id, {
            curatedCompetitors,
            suppressAutomaticCompetitors: true,
            resolvedCategory: {
              categoryId: resolution.categoryId,
              categoryName: resolution.categoryName
            },
            allowMissingCost: mode === "manual"
          });
```

Em seguida, o bloco que monta `matrix` (linhas ~272-299) chama `evaluateMlPricingMatrix`/`quoteMlPricingMatrix` passando `cost` como argumento obrigatório (`number`). Troque:

```ts
          const matrix = mode === "manual"
            ? await evaluateMlPricingMatrix({
                categoryId: result.categoryId ?? "",
                price: manualPrice!,
                cost,
                taxPercent,
```

por:

```ts
          const matrix = mode === "manual"
            ? await evaluateMlPricingMatrix({
                categoryId: result.categoryId ?? "",
                price: manualPrice!,
                cost: cost ?? 0,
                taxPercent,
```

(o branch `quoteMlPricingMatrix`, usado só no modo margem, nunca roda com `cost == null` porque o gate do Step 4 já bloqueou esse caso antes de chegar aqui — nenhuma mudança necessária nele.)

**Importante:** esse `cost ?? 0` faz `evaluateMlPricingMatrix` calcular `netProfit`/`netMarginPercent` como se o custo fosse zero (lucro artificialmente inflado) — esses dois campos vão parar em `PricingListingScenario` via `toMlPricingScenarioPersistence` (`lib/ml-pricing-result-matrix.ts:181-182`) e NÃO devem persistir esse valor fabricado. Troque (linhas ~300-302):

```ts
          const persistedScenarios = matrix.scenarios.flatMap((scenario) =>
            toMlPricingScenarioPersistence(scenario, sellerReputation)
          );
```

por:

```ts
          const persistedScenarios = matrix.scenarios.flatMap((scenario) =>
            toMlPricingScenarioPersistence(scenario, sellerReputation)
          ).map((scenario) => cost == null
            ? { ...scenario, netProfit: null, netMarginPercent: null }
            : scenario
          );
```

(`cost` aqui é o custo REAL do produto, já em escopo desde o topo do `slice.map` - `null` quando ausente. Quando presente, o `.map` é um no-op, comportamento idêntico ao atual.)

- [ ] **Step 10: Adicionar o teste que trava o `netProfit`/`netMarginPercent` nulos quando falta custo**

Adicione ao `describe` principal de `tests/generate-ml-prices-route.test.ts` (mesmo arquivo do Step 2 deste task) — vai precisar de um mock pro `scenarios.create` dentro do `pricingProductResultCreate`, então capture o argumento da chamada:

```ts
  it("modo manual sem custo: cenarios persistidos nao tem lucro/margem inventados a partir de custo zero", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    productFindMany.mockResolvedValue([{
      id: "sem-custo-manual-2",
      sku: "SEM-CUSTO-MANUAL-2",
      gtin: null,
      originalName: "Produto sem custo, preco manual 2",
      price: 90,
      rawSpreadsheetData: JSON.stringify({ Custo: "" }),
      pricingListingTypeId: null,
      pricingBuyerFreeShipping: null,
      decisions: []
    }]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    productReviewUpdate.mockResolvedValue({});
    pricingRunUpdate.mockResolvedValue({});

    await POST(
      request({ mode: "manual", manualPrices: { "sem-custo-manual-2": 79.9 } }),
      { params: Promise.resolve({ id: "proj1" }) }
    );
    await new Promise((resolve) => setImmediate(resolve));

    const [call] = pricingProductResultCreate.mock.calls.filter(
      ([args]) => args.data.productReviewId === "sem-custo-manual-2"
    );
    const scenarios = call[0].data.scenarios?.create ?? [];
    expect(scenarios.length).toBeGreaterThan(0);
    for (const scenario of scenarios) {
      expect(scenario.netProfit).toBeNull();
      expect(scenario.netMarginPercent).toBeNull();
    }
  });
```

Se a integração com `calculateMlPricingScenario`/`quoteOfficialMlScenario` real (não mockada) tornar este teste caro/instável de rodar via `generate-ml-prices-route.test.ts` (que não mocka essas camadas mais profundas - confira `tests/generate-ml-prices-route-engine-integration.test.ts`, que parece existir justamente pra esse tipo de teste de integração mais pesado), mova este teste pra esse arquivo de integração em vez de `generate-ml-prices-route.test.ts`, seguindo o padrão de mocks que ele já usa.

- [ ] **Step 11: Rodar todos os testes deste task e confirmar que passam**

Run: `npx vitest run tests/generate-ml-prices-route.test.ts tests/pricing-engine-catalog-resolution.test.ts`
Expected: todos passam. Se o Step 10 foi movido pra `tests/generate-ml-prices-route-engine-integration.test.ts`, inclua esse arquivo no comando também.

- [ ] **Step 12: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros (confirma que `cost ?? 0` resolve os tipos exigidos por `evaluateMlPricingMatrix`/`calculateMlPricingScenario`).

- [ ] **Step 13: Commit**

```bash
git add app/api/projects/[id]/generate-ml-prices/route.ts lib/pricing-engine.ts tests/generate-ml-prices-route.test.ts tests/pricing-engine-catalog-resolution.test.ts
git commit -m "fix(pricing): preco manual ML nao exige mais custo cadastrado"
```

---

### Task 2: Rotas `generate-tiktok-prices` e `generate-shopee-prices` — mesmo gate condicional

**Files:**
- Modify: `app/api/projects/[id]/generate-tiktok-prices/route.ts:104-177,254-270`
- Modify: `app/api/projects/[id]/generate-shopee-prices/route.ts:116-171,296-312`
- Test: `tests/generate-tiktok-prices-route.test.ts` (já existe)
- Test: `tests/generate-shopee-prices-route.test.ts` (já existe)

**Interfaces:**
- Consumes: nada novo.
- Produces: `calculateProduct(...)` em cada rota passa a aceitar `cost: number | null` (em vez de exigir `cost > 0` internamente) quando `body.mode === "manual"`.

Cada uma destas duas rotas tem EXATAMENTE dois pontos com a mesma trava (a função `calculateProduct` no topo do arquivo, e o bloco do handler principal). Este task cobre as duas rotas juntas porque o código é estruturalmente idêntico (mesma correção, arquivos irmãos).

- [ ] **Step 1: TikTok — escrever os testes que falham**

Adicione ao final do `describe` em `tests/generate-tiktok-prices-route.test.ts`:

```ts
  it("modo manual: produto sem custo NAO e mais bloqueado, desde que tenha preco manual valido", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    productFindMany.mockResolvedValue([withoutCost]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    const response = await POST(
      request({ mode: "manual", manualPrices: { parent2: 79.9 }, taxPercent: 0 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );
    const payload = await response.json();

    expect(payload).toEqual({
      ok: true,
      total: 1,
      priced: 1,
      skipped: 0,
      failed: 0,
      runId: "run1"
    });
    expect(pricingProductResultCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          productReviewId: "parent2",
          cost: null,
          suggestedPrice: 79.9,
          status: "ok"
        })
      })
    );
  });

  it("modo margem: custo ausente continua bloqueando (regressao)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    projectFindUnique.mockResolvedValue(project);
    productFindMany.mockResolvedValue([withoutCost]);
    pricingRunCreate.mockResolvedValue({ id: "run1" });
    pricingProductResultCreate.mockResolvedValue({ id: "result1" });
    pricingRunUpdate.mockResolvedValue({});

    await POST(
      request({ mode: "margin", marginPercent: 20, taxPercent: 0 }),
      { params: Promise.resolve({ id: "proj1" }) }
    );

    expect(pricingProductResultCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          productReviewId: "parent2",
          error: "Sem custo valido. Defina o custo do produto no Bling antes de gerar o preco.",
          status: "error"
        })
      })
    );
  });
```

- [ ] **Step 2: Rodar e confirmar que o primeiro teste falha, o segundo passa**

Run: `npx vitest run tests/generate-tiktok-prices-route.test.ts -t "modo manual: produto sem custo"`
Expected: FAIL.

Run: `npx vitest run tests/generate-tiktok-prices-route.test.ts -t "modo margem: custo ausente continua bloqueando"`
Expected: PASS (regressão já ok hoje).

- [ ] **Step 3: TikTok — implementar o gate condicional em `calculateProduct`**

Em `app/api/projects/[id]/generate-tiktok-prices/route.ts`, troque:

```ts
function calculateProduct(
  product: TikTokProduct,
  runId: string,
  body: GenerateTikTokBody,
  manualPrice: number | undefined
): PersistedTikTokResult | null {
  const raw = fromJsonString<Record<string, unknown>>(
    product.rawSpreadsheetData,
    {}
  );
  const cost = readProductCost(raw);
  if (cost == null || cost <= 0) return null;
```

por:

```ts
function calculateProduct(
  product: TikTokProduct,
  runId: string,
  body: GenerateTikTokBody,
  manualPrice: number | undefined
): PersistedTikTokResult | null {
  const raw = fromJsonString<Record<string, unknown>>(
    product.rawSpreadsheetData,
    {}
  );
  const cost = readProductCost(raw);
  if (body.mode !== "manual" && (cost == null || cost <= 0)) return null;
```

Mais abaixo, na mesma função, troque:

```ts
  const extraPercent = body.extraPercent ?? 0;
  const extraFixedFee = body.extraFixedFee ?? 0;
  const costCents = moneyToCents(cost, "cost");
```

por:

```ts
  const extraPercent = body.extraPercent ?? 0;
  const extraFixedFee = body.extraFixedFee ?? 0;
  const costCents = moneyToCents(cost ?? 0, "cost");
```

E troque o retorno da função (bloco `return { data: { ... cost: normalizedCost, ... } }`) trocando `cost: normalizedCost` por `cost: cost ?? null` (grava o custo REAL — possivelmente ausente — não o `0` técnico usado só pro cálculo de fees):

```ts
  return {
    data: {
      pricingRunId: runId,
      productReviewId: product.id,
      sku: product.sku,
      productName: product.originalName,
      cost: cost ?? null,
      currentPrice,
```

Note que o tipo `PersistedTikTokResult["data"]["cost"]` está declarado como `number` no topo do arquivo — atualize pra `number | null`:

```ts
type PersistedTikTokResult = {
  data: {
    pricingRunId: string;
    productReviewId: string;
    sku: string | null;
    productName: string;
    cost: number | null;
    currentPrice: number | null;
```

- [ ] **Step 4: TikTok — ajustar o bloco do handler principal**

No `POST`, troque (linhas ~253-271):

```ts
    const cost = readProductCost(raw);
    if (cost == null || cost <= 0) {
      skipped++;
      // Sem custo nao pode ser precificado, mas ainda precisa aparecer na
      // revisao (como erro) - senao o produto some da lista sem explicacao.
      await prisma.pricingProductResult.create({
        data: {
          pricingRunId: run.id,
          productReviewId: product.id,
          sku: product.sku,
          productName: product.originalName,
          cost,
          currentPrice: product.price,
          error: "Sem custo valido. Defina o custo do produto no Bling antes de gerar o preco.",
          status: "error"
        }
      });
      continue;
    }
```

por:

```ts
    const cost = readProductCost(raw);
    if (body.mode !== "manual" && (cost == null || cost <= 0)) {
      skipped++;
      // Sem custo nao pode ser precificado no modo margem, mas ainda precisa
      // aparecer na revisao (como erro) - senao o produto some da lista sem
      // explicacao.
      await prisma.pricingProductResult.create({
        data: {
          pricingRunId: run.id,
          productReviewId: product.id,
          sku: product.sku,
          productName: product.originalName,
          cost,
          currentPrice: product.price,
          error: "Sem custo valido. Defina o custo do produto no Bling antes de gerar o preco.",
          status: "error"
        }
      });
      continue;
    }
```

- [ ] **Step 5: Rodar os testes do TikTok e confirmar que passam**

Run: `npx vitest run tests/generate-tiktok-prices-route.test.ts`
Expected: todos os testes passam.

- [ ] **Step 6: Repetir os Steps 1-5 para Shopee**

Mesma mudança, em `tests/generate-shopee-prices-route.test.ts` e `app/api/projects/[id]/generate-shopee-prices/route.ts` — o código é idêntico ao TikTok exceto por incluir `sellerType` como parâmetro extra em `calculateProduct` (mantenha esse parâmetro intacto, só mexa nas linhas de custo). Confirme o nome do produto sem custo usado no teste existente deste arquivo (procure a constante equivalente a `withoutCost` no topo de `tests/generate-shopee-prices-route.test.ts` antes de escrever os dois testes novos — pode ter um nome/id diferente do arquivo do TikTok).

- [ ] **Step 7: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 8: Commit**

```bash
git add app/api/projects/[id]/generate-tiktok-prices/route.ts app/api/projects/[id]/generate-shopee-prices/route.ts tests/generate-tiktok-prices-route.test.ts tests/generate-shopee-prices-route.test.ts
git commit -m "fix(pricing): preco manual TikTok e Shopee nao exigem mais custo cadastrado"
```

---

### Task 3: Teste de regressão em `lib/pricing-decision-view.ts` (sem mudança de código)

**Files:**
- Modify: `tests/pricing-decision-view.test.ts:24-40`

**Interfaces:**
- Consumes: `toPricingDecision` (já existe, sem mudança de assinatura).
- Produces: nada novo — só trava o comportamento já correto contra regressão.

- [ ] **Step 1: Reforçar o teste existente "nao inventa lucro quando o custo esta ausente"**

`lib/pricing-decision-view.ts` já retorna `profit: null` quando `cost == null`, mas com `netReceivable`/`taxAmount`/`extraFeeAmount` continuando números (confirmado lendo o código-fonte — nenhuma mudança necessária nele). O teste atual (linhas 24-40) só confere `profit`/`status` — adicione as asserções que faltam pra travar esse comportamento contra regressão futura. Troque:

```ts
  it("nao inventa lucro quando o custo esta ausente", () => {
    const decision = toPricingDecision({
      status: "ok",
      error: null,
      cost: null,
      suggestedPrice: 50,
      marketplaceFeeAmount: 12,
      shippingCostAmount: 5,
      competitorAverage: null,
      competitorCount: 0,
      desiredMarginPercent: null,
      competitivenessStatus: "sem concorrente"
    });

    expect(decision.profit).toBeNull();
    expect(decision.status).toBe("Sem custo");
  });
```

por:

```ts
  it("nao inventa lucro quando o custo esta ausente, mas preco/taxas continuam calculados", () => {
    const decision = toPricingDecision({
      status: "ok",
      error: null,
      cost: null,
      suggestedPrice: 50,
      marketplaceFeeAmount: 12,
      shippingCostAmount: 5,
      taxPercent: 6,
      extraPercent: 2,
      extraFixedFee: 1,
      competitorAverage: null,
      competitorCount: 0,
      desiredMarginPercent: null,
      competitivenessStatus: "sem concorrente"
    });

    expect(decision.profit).toBeNull();
    expect(decision.status).toBe("Sem custo");
    // Preco/taxas/"voce recebe" NAO dependem de custo - so lucro/margem ficam
    // indisponiveis. Trava esse comportamento contra regressao futura.
    expect(decision.netReceivable).toBe(33);
    expect(decision.taxAmount).toBe(3);
    expect(decision.extraFeeAmount).toBe(2);
  });
```

- [ ] **Step 2: Rodar o teste e confirmar que passa sem nenhuma mudança em `lib/pricing-decision-view.ts`**

Run: `npx vitest run tests/pricing-decision-view.test.ts`
Expected: PASS (nenhuma alteração de código-fonte necessária — só a asserção nova).

- [ ] **Step 3: Commit**

```bash
git add tests/pricing-decision-view.test.ts
git commit -m "test(pricing): trava que Sem custo mantem preco/taxas calculados no ML"
```

---

### Task 4: `persistedPresentation` em `TikTokPricingTable.tsx` — não descartar a linha por custo ausente

**Files:**
- Modify: `components/TikTokPricingTable.tsx:49-56,547-630,485-510`
- Test: novo arquivo `tests/tiktok-pricing-table-presentation.test.ts`

Este componente não exporta hoje `persistedPresentation`/`presentationFor` (funções internas do módulo). Pra testar sem exportar funções só-pra-teste, exporte-as (mudança mínima, mesmo padrão problemático não existe hoje no arquivo porque nada nele tinha teste próprio — mas é a forma mais direta de testar lógica de apresentação sem montar o DOM inteiro).

**Interfaces:**
- Consumes: nada novo.
- Produces: `export function persistedPresentation(...)`, `export function presentationFor(...)`, `export type Presentation` — `profitCents`/`marginBps` passam a ser `number | null` em vez de `number`.

- [ ] **Step 1: Escrever o teste que falha**

Crie `tests/tiktok-pricing-table-presentation.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { persistedPresentation, presentationFor } from "@/components/TikTokPricingTable";

const baseResult = {
  id: "result-1",
  productReviewId: "review-1",
  productName: "Produto Teste",
  sku: "SKU-1",
  cost: null,
  suggestedPrice: 100,
  marketplaceFeeAmount: 10,
  fixedFeeAmount: 2,
  shippingCostAmount: 5,
  taxPercent: 0,
  extraPercent: 0,
  extraFixedFee: 0,
  rawMarketplaceFee: null,
  productReview: null
};

describe("persistedPresentation (TikTok)", () => {
  it("custo ausente: preco/taxas/voce-recebe calculados, lucro/margem null (nao descarta a linha)", () => {
    const presentation = persistedPresentation(baseResult);

    expect(presentation).not.toBeNull();
    expect(presentation?.priceCents).toBe(10_000);
    expect(presentation?.totalFeeCents).toBe(1_700);
    expect(presentation?.netReceivableCents).toBe(8_300);
    expect(presentation?.profitCents).toBeNull();
    expect(presentation?.marginBps).toBeNull();
  });

  it("custo presente: lucro/margem calculados normalmente (regressao)", () => {
    const presentation = persistedPresentation({ ...baseResult, cost: 40 });

    expect(presentation?.profitCents).toBe(4_300);
    expect(presentation?.marginBps).toBe(430);
  });

  it("preco ausente/invalido continua descartando a linha inteira", () => {
    expect(persistedPresentation({ ...baseResult, suggestedPrice: null })).toBeNull();
    expect(persistedPresentation({ ...baseResult, suggestedPrice: 0 })).toBeNull();
  });
});

describe("presentationFor - edicao ao vivo de preco (TikTok)", () => {
  it("editando preco sem custo: preco/taxas calculados, lucro/margem null", () => {
    const presentation = presentationFor(baseResult, "100,00", undefined);

    expect(presentation).not.toBeNull();
    expect(presentation?.priceCents).toBe(10_000);
    expect(presentation?.profitCents).toBeNull();
    expect(presentation?.marginBps).toBeNull();
  });

  it("editando preco com custo editado na propria linha: lucro/margem calculados", () => {
    const presentation = presentationFor(baseResult, "100,00", "40,00");

    expect(presentation?.profitCents).toBe(4_300);
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/tiktok-pricing-table-presentation.test.ts`
Expected: FAIL (funções não exportadas ainda / `persistedPresentation` ainda retorna `null` quando falta custo).

- [ ] **Step 3: Exportar as funções e atualizar o tipo `Presentation`**

Em `components/TikTokPricingTable.tsx`, troque a declaração do tipo (linhas ~49-56):

```ts
type Presentation = {
  priceCents: number;
  totalFeeCents: number;
  netReceivableCents: number;
  profitCents: number;
  marginBps: number;
  scenario: TikTokScenario | null;
};
```

por:

```ts
export type Presentation = {
  priceCents: number;
  totalFeeCents: number;
  netReceivableCents: number;
  profitCents: number | null;
  marginBps: number | null;
  scenario: TikTokScenario | null;
};
```

- [ ] **Step 4: Ajustar `presentationFor` — branch de edição ao vivo**

Troque:

```ts
function presentationFor(
  result: TikTokPricingTableResult,
  editedPrice: string | undefined,
  editedCost: string | undefined
): Presentation | null {
  const costCents = editedCost !== undefined
    ? parseMoneyCents(editedCost)
    : toCents(result.cost);
  if (editedPrice !== undefined) {
    const priceCents = parseMoneyCents(editedPrice);
    if (priceCents == null || priceCents <= 0 || costCents == null) return null;
    try {
      const scenario = evaluateTikTokPrice({
        priceCents,
        costCents,
        taxBps: percentToBps(result.taxPercent),
        extraPercentBps: percentToBps(result.extraPercent),
        extraFixedCents: toCents(result.extraFixedFee) ?? 0
      });
      return {
        priceCents,
        totalFeeCents: scenario.totalDeductionsCents,
        netReceivableCents: scenario.netReceivableCents,
        profitCents: scenario.profitCents,
        marginBps: scenario.marginBps,
        scenario
      };
    } catch {
      return null;
    }
  }
  return persistedPresentation(result, costCents);
}
```

por:

```ts
export function presentationFor(
  result: TikTokPricingTableResult,
  editedPrice: string | undefined,
  editedCost: string | undefined
): Presentation | null {
  const costCents = editedCost !== undefined
    ? parseMoneyCents(editedCost)
    : toCents(result.cost);
  if (editedPrice !== undefined) {
    const priceCents = parseMoneyCents(editedPrice);
    if (priceCents == null || priceCents <= 0) return null;
    try {
      // costCents so e obrigatorio pro motor calcular fees/net-receivable -
      // esses NAO dependem do valor de custo em si (so lucro/margem dependem).
      // Quando falta custo, passa 0 so pro motor rodar e depois sobrescreve
      // lucro/margem pra null - nunca usa esse 0 como custo real.
      const scenario = evaluateTikTokPrice({
        priceCents,
        costCents: costCents ?? 0,
        taxBps: percentToBps(result.taxPercent),
        extraPercentBps: percentToBps(result.extraPercent),
        extraFixedCents: toCents(result.extraFixedFee) ?? 0
      });
      return {
        priceCents,
        totalFeeCents: scenario.totalDeductionsCents,
        netReceivableCents: scenario.netReceivableCents,
        profitCents: costCents != null ? scenario.profitCents : null,
        marginBps: costCents != null ? scenario.marginBps : null,
        scenario
      };
    } catch {
      return null;
    }
  }
  return persistedPresentation(result, costCents);
}
```

- [ ] **Step 5: Ajustar `persistedPresentation`**

Troque:

```ts
function persistedPresentation(
  result: TikTokPricingTableResult,
  costCentsOverride?: number | null
): Presentation | null {
  const priceCents = toCents(result.suggestedPrice);
  const costCents = costCentsOverride !== undefined ? costCentsOverride : toCents(result.cost);
  if (priceCents == null || priceCents <= 0 || costCents == null) return null;
  const feeBreakdown = parseFeeBreakdown(result.rawMarketplaceFee);
  const marketplaceFeeCents = feeBreakdown?.totalFeeCents ??
    (toCents(result.marketplaceFeeAmount) ?? 0) +
      (toCents(result.fixedFeeAmount) ?? 0);
  const totalFeeCents =
    marketplaceFeeCents +
    roundedPercentAmount(priceCents, result.taxPercent) +
    roundedPercentAmount(priceCents, result.extraPercent) +
    (toCents(result.extraFixedFee) ?? 0) +
    (toCents(result.shippingCostAmount) ?? 0);
  const netReceivableCents = priceCents - totalFeeCents;
  const profitCents = netReceivableCents - costCents;
  return {
    priceCents,
    totalFeeCents,
    netReceivableCents,
    profitCents,
    marginBps: Math.round(profitCents * 10_000 / priceCents),
    scenario: null
  };
}
```

por:

```ts
export function persistedPresentation(
  result: TikTokPricingTableResult,
  costCentsOverride?: number | null
): Presentation | null {
  const priceCents = toCents(result.suggestedPrice);
  const costCents = costCentsOverride !== undefined ? costCentsOverride : toCents(result.cost);
  if (priceCents == null || priceCents <= 0) return null;
  const feeBreakdown = parseFeeBreakdown(result.rawMarketplaceFee);
  const marketplaceFeeCents = feeBreakdown?.totalFeeCents ??
    (toCents(result.marketplaceFeeAmount) ?? 0) +
      (toCents(result.fixedFeeAmount) ?? 0);
  const totalFeeCents =
    marketplaceFeeCents +
    roundedPercentAmount(priceCents, result.taxPercent) +
    roundedPercentAmount(priceCents, result.extraPercent) +
    (toCents(result.extraFixedFee) ?? 0) +
    (toCents(result.shippingCostAmount) ?? 0);
  const netReceivableCents = priceCents - totalFeeCents;
  const profitCents = costCents != null ? netReceivableCents - costCents : null;
  return {
    priceCents,
    totalFeeCents,
    netReceivableCents,
    profitCents,
    marginBps: profitCents != null ? Math.round(profitCents * 10_000 / priceCents) : null,
    scenario: null
  };
}
```

- [ ] **Step 6: Ajustar `affiliateProfitCentsFor`/`affiliateMarginBps` pra propagar `null`**

Troque:

```ts
function affiliateProfitCentsFor(presentation: Presentation, affiliateBps: number) {
  return presentation.profitCents -
    affiliateFeeCentsFor(presentation.priceCents, affiliateBps);
}

function affiliateMarginBps(presentation: Presentation, affiliateBps: number) {
  const profitCents = affiliateProfitCentsFor(presentation, affiliateBps);
  return Math.round(profitCents * 10_000 / presentation.priceCents);
}
```

por:

```ts
function affiliateProfitCentsFor(presentation: Presentation, affiliateBps: number): number | null {
  if (presentation.profitCents == null) return null;
  return presentation.profitCents -
    affiliateFeeCentsFor(presentation.priceCents, affiliateBps);
}

function affiliateMarginBps(presentation: Presentation, affiliateBps: number): number | null {
  const profitCents = affiliateProfitCentsFor(presentation, affiliateBps);
  if (profitCents == null) return null;
  return Math.round(profitCents * 10_000 / presentation.priceCents);
}
```

- [ ] **Step 7: Ajustar o JSX que renderiza lucro/margem (linhas ~490-510) pra tratar `null` como "—"**

Troque:

```tsx
      <Cell>
        {presentation ? moneyFromCents(presentation.profitCents) : "—"}
      </Cell>
      <Cell>
        {presentation ? percentFromBps(presentation.marginBps) : "—"}
      </Cell>
      <Cell>
        {presentation
          ? moneyFromCents(affiliateNetReceivableCents(presentation, affiliateBps))
          : "—"}
      </Cell>
      <Cell>
        {presentation
          ? moneyFromCents(affiliateProfitCentsFor(presentation, affiliateBps))
          : "—"}
      </Cell>
      <Cell>
        {presentation
          ? percentFromBps(affiliateMarginBps(presentation, affiliateBps))
          : "—"}
      </Cell>
```

por:

```tsx
      <Cell>
        {presentation?.profitCents != null ? moneyFromCents(presentation.profitCents) : "—"}
      </Cell>
      <Cell>
        {presentation?.marginBps != null ? percentFromBps(presentation.marginBps) : "—"}
      </Cell>
      <Cell>
        {presentation
          ? moneyFromCents(affiliateNetReceivableCents(presentation, affiliateBps))
          : "—"}
      </Cell>
      <Cell>
        {(() => {
          const affiliateProfit = presentation
            ? affiliateProfitCentsFor(presentation, affiliateBps)
            : null;
          return affiliateProfit != null ? moneyFromCents(affiliateProfit) : "—";
        })()}
      </Cell>
      <Cell>
        {(() => {
          const affiliateMargin = presentation
            ? affiliateMarginBps(presentation, affiliateBps)
            : null;
          return affiliateMargin != null ? percentFromBps(affiliateMargin) : "—";
        })()}
      </Cell>
```

- [ ] **Step 8: Rodar o teste novo e confirmar que passa**

Run: `npx vitest run tests/tiktok-pricing-table-presentation.test.ts`
Expected: PASS.

- [ ] **Step 9: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 10: Commit**

```bash
git add components/TikTokPricingTable.tsx tests/tiktok-pricing-table-presentation.test.ts
git commit -m "fix(pricing): tabela TikTok nao descarta a linha quando falta custo, so lucro/margem"
```

---

### Task 5: Mesmo ajuste em `ShopeePricingTable.tsx`

**Files:**
- Modify: `components/ShopeePricingTable.tsx:55-62,545-609,495-503`
- Test: novo arquivo `tests/shopee-pricing-table-presentation.test.ts`

**Interfaces:**
- Consumes: nada novo.
- Produces: `export function persistedPresentation(...)`, `export function presentationFor(...)`, `export type Presentation` — mesma mudança de `Task 4`, adaptada aos parâmetros próprios do Shopee (`sellerType`, sem colunas de afiliado).

- [ ] **Step 1: Escrever o teste que falha**

Crie `tests/shopee-pricing-table-presentation.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { persistedPresentation, presentationFor } from "@/components/ShopeePricingTable";

const baseResult = {
  id: "result-1",
  productReviewId: "review-1",
  productName: "Produto Teste",
  sku: "SKU-1",
  cost: null,
  suggestedPrice: 100,
  marketplaceFeeAmount: 10,
  fixedFeeAmount: 2,
  shippingCostAmount: 5,
  taxPercent: 0,
  extraPercent: 0,
  extraFixedFee: 0,
  rawMarketplaceFee: null,
  productReview: null
};

describe("persistedPresentation (Shopee)", () => {
  it("custo ausente: preco/taxas/voce-recebe calculados, lucro/margem null (nao descarta a linha)", () => {
    const presentation = persistedPresentation(baseResult);

    expect(presentation).not.toBeNull();
    expect(presentation?.priceCents).toBe(10_000);
    expect(presentation?.totalFeeCents).toBe(1_700);
    expect(presentation?.netReceivableCents).toBe(8_300);
    expect(presentation?.profitCents).toBeNull();
    expect(presentation?.marginBps).toBeNull();
  });

  it("custo presente: lucro/margem calculados normalmente (regressao)", () => {
    const presentation = persistedPresentation({ ...baseResult, cost: 40 });

    expect(presentation?.profitCents).toBe(4_300);
    expect(presentation?.marginBps).toBe(430);
  });
});

describe("presentationFor - edicao ao vivo de preco (Shopee)", () => {
  it("editando preco sem custo: preco/taxas calculados, lucro/margem null", () => {
    const presentation = presentationFor(baseResult, "100,00", undefined, "cnpj");

    expect(presentation).not.toBeNull();
    expect(presentation?.priceCents).toBe(10_000);
    expect(presentation?.profitCents).toBeNull();
    expect(presentation?.marginBps).toBeNull();
  });

  it("editando preco com custo editado na propria linha: lucro/margem calculados", () => {
    const presentation = presentationFor(baseResult, "100,00", "40,00", "cnpj");

    expect(presentation?.profitCents).toBe(4_300);
  });
});
```

Ajuste os valores esperados de `totalFeeCents`/`netReceivableCents`/`profitCents` se a leitura do arquivo mostrar que o cálculo de taxas do Shopee difere do TikTok neste exato cenário (`sellerShippingCostAmount` entra na conta do Shopee via `result.shippingCostAmount`, igual ao TikTok) — confira rodando o teste e ajustando os números conforme o resultado real do `persistedPresentation`, não adivinhe.

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/shopee-pricing-table-presentation.test.ts`
Expected: FAIL.

- [ ] **Step 3: Aplicar em `components/ShopeePricingTable.tsx` as mesmas 5 mudanças da Task 4**

Repita, adaptado a este arquivo:
1. `type Presentation` (linhas ~55-62) → `export type Presentation`, `profitCents`/`marginBps` viram `number | null`.
2. `presentationFor` (linhas ~545-580): remove `|| costCents == null` da guarda de preço, usa `costCents: costCents ?? 0` na chamada de `evaluateShopeePrice`, e retorna `profitCents`/`marginBps` como `null` quando `costCents == null` (mesmo padrão do Step 4 da Task 4) — mantenha o parâmetro `sellerType` intacto na assinatura e na chamada.
3. `persistedPresentation` (linhas ~582-609): mesma mudança do Step 5 da Task 4 (`if (priceCents == null || priceCents <= 0) return null;` sem exigir `costCents`, `profitCents`/`marginBps` condicionais).
4. Este arquivo NÃO tem `affiliateProfitCentsFor`/`affiliateMarginBps` (sem colunas de afiliado no Shopee) — pule esse passo.
5. JSX (linhas ~495-503): troque `{presentation ? moneyFromCents(presentation.profitCents) : "—"}` por `{presentation?.profitCents != null ? moneyFromCents(presentation.profitCents) : "—"}`, e o mesmo padrão pra `marginBps`/`percentFromBps`.

Exporte também `presentationFor`/`persistedPresentation` (adicione `export` antes de `function`).

- [ ] **Step 4: Rodar o teste novo e confirmar que passa**

Run: `npx vitest run tests/shopee-pricing-table-presentation.test.ts`
Expected: PASS.

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Commit**

```bash
git add components/ShopeePricingTable.tsx tests/shopee-pricing-table-presentation.test.ts
git commit -m "fix(pricing): tabela Shopee nao descarta a linha quando falta custo, so lucro/margem"
```

---

### Task 6: Nova rota `app/api/products/[id]/cost/route.ts`

**Files:**
- Create: `app/api/products/[id]/cost/route.ts`
- Test: `tests/product-cost-route.test.ts`

**Interfaces:**
- Consumes: `ensureProjectAccess` (`@/lib/project-context`), `getSessionUser` (`@/lib/session`), `parseBrazilianNumber` (`@/lib/utils`), `fromJsonString`/`toJsonString` (`@/lib/json`), `prisma` (`@/lib/prisma`).
- Produces: `export async function PUT(request: Request, context: { params: Promise<{ id: string }> })` — `id` aqui é o `ProductReview.id` (não um `PricingProductResult.id`).

Este é o mesmo contrato de `app/api/pricing/results/[id]/cost/route.ts`, mas resolvendo direto por `productReviewId` (a grade de preço manual roda ANTES de existir qualquer `PricingProductResult`).

- [ ] **Step 1: Escrever o teste que falha**

Crie `tests/product-cost-route.test.ts`:

```ts
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));

const {
  productReviewFindUnique,
  productReviewUpdate,
  approvalUpdateMany,
  transaction
} = vi.hoisted(() => ({
  productReviewFindUnique: vi.fn(),
  productReviewUpdate: vi.fn(),
  approvalUpdateMany: vi.fn(),
  transaction: vi.fn()
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productReviewFindUnique },
    $transaction: transaction
  }
}));

import { PUT } from "@/app/api/products/[id]/cost/route";
import { ensureProjectAccess } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";

const user = { id: "user-1", email: "user@example.com", role: "operador" };
const project = { id: "project-1", ownerId: "user-1", name: "Projeto" };
const baseProductReview = {
  id: "review-1",
  cost: 45.79,
  rawSpreadsheetData: JSON.stringify({ Custo: 45.79, Outro: "valor" }),
  project
};

function request(body: Record<string, unknown>) {
  return new Request("http://localhost/api/products/review-1/cost", {
    method: "PUT",
    body: JSON.stringify(body)
  });
}

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset();
  vi.mocked(ensureProjectAccess).mockReset();
  productReviewFindUnique.mockReset();
  productReviewUpdate.mockReset();
  approvalUpdateMany.mockReset();
  transaction.mockReset();
  transaction.mockImplementation(async (
    callback: (database: Record<string, unknown>) => Promise<unknown>
  ) => callback({
    productReview: { update: productReviewUpdate },
    marketplacePriceApproval: { updateMany: approvalUpdateMany }
  }));
});

describe("PUT /api/products/[id]/cost", () => {
  it("sem autorizacao nao atualiza nada", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(null);

    const response = await PUT(request({ cost: 50 }), {
      params: Promise.resolve({ id: "review-1" })
    });

    expect(response.status).toBe(401);
    expect(productReviewFindUnique).not.toHaveBeenCalled();
  });

  it("rejeita custo invalido (zero, negativo ou nao numerico) sem consultar o banco", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);

    for (const cost of [0, -5, "abc", undefined]) {
      const response = await PUT(request({ cost }), {
        params: Promise.resolve({ id: "review-1" })
      });
      expect(response.status).toBe(400);
    }
    expect(productReviewFindUnique).not.toHaveBeenCalled();
  });

  it("404 quando o produto nao existe ou o usuario nao tem acesso ao projeto", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(false);
    productReviewFindUnique.mockResolvedValue(baseProductReview);

    const response = await PUT(request({ cost: 50 }), {
      params: Promise.resolve({ id: "review-1" })
    });

    expect(response.status).toBe(404);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("aceita custo em formato BR, grava no produto (coluna + rawSpreadsheetData)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    productReviewFindUnique.mockResolvedValue(baseProductReview);

    const response = await PUT(request({ cost: "48,50" }), {
      params: Promise.resolve({ id: "review-1" })
    });
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({ ok: true, cost: 48.5 });
    expect(productReviewUpdate).toHaveBeenCalledWith({
      where: { id: "review-1" },
      data: {
        cost: 48.5,
        rawSpreadsheetData: JSON.stringify({ Custo: 48.5, Outro: "valor" })
      }
    });
  });

  it("custo mudou -> invalida aprovacoes aprovadas do produto (qualquer marketplace)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    productReviewFindUnique.mockResolvedValue(baseProductReview);

    await PUT(request({ cost: 48.5 }), {
      params: Promise.resolve({ id: "review-1" })
    });

    expect(approvalUpdateMany).toHaveBeenCalledWith({
      where: { productReviewId: "review-1", status: "approved" },
      data: { status: "stale", invalidatedAt: expect.any(Date) }
    });
  });

  it("custo igual ao atual -> nao invalida aprovacoes (evita ruido em salvar sem mudar nada)", async () => {
    vi.mocked(getSessionUser).mockResolvedValue(user as never);
    vi.mocked(ensureProjectAccess).mockResolvedValue(true);
    productReviewFindUnique.mockResolvedValue(baseProductReview);

    await PUT(request({ cost: 45.79 }), {
      params: Promise.resolve({ id: "review-1" })
    });

    expect(approvalUpdateMany).not.toHaveBeenCalled();
    expect(productReviewUpdate).toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/product-cost-route.test.ts`
Expected: FAIL (arquivo de rota ainda não existe).

- [ ] **Step 3: Criar a rota**

Crie `app/api/products/[id]/cost/route.ts`:

```ts
import { NextResponse } from "next/server";
import { fromJsonString, toJsonString } from "@/lib/json";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { parseBrazilianNumber } from "@/lib/utils";

// Edicao manual do custo direto pelo productReviewId - usada pela grade de
// preco manual, que roda ANTES de existir qualquer PricingProductResult (por
// isso nao reusa /api/pricing/results/[id]/cost, que depende de um resultado
// ja persistido). Mesma logica de persistencia: grava ProductReview.cost +
// rawSpreadsheetData.Custo, invalida aprovacoes aprovadas quando o custo muda.
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  }

  const body = await request.json().catch(() => null) as { cost?: unknown } | null;
  const cost = parseBrazilianNumber(body?.cost);
  if (cost == null || cost <= 0) {
    return NextResponse.json({ ok: false, error: "Custo inválido." }, { status: 400 });
  }

  const { id } = await context.params;
  const productReview = await prisma.productReview.findUnique({
    where: { id },
    include: { project: true }
  });
  if (!productReview || !productReview.project || !(await ensureProjectAccess(user, productReview.project))) {
    return NextResponse.json({ ok: false, error: "Produto não encontrado." }, { status: 404 });
  }

  const costChanged = productReview.cost !== cost;

  await prisma.$transaction(async (database) => {
    const raw = fromJsonString<Record<string, unknown>>(productReview.rawSpreadsheetData, {});
    raw.Custo = cost;
    await database.productReview.update({
      where: { id },
      data: { cost, rawSpreadsheetData: toJsonString(raw) }
    });
    // Custo mudou -> qualquer aprovacao anterior foi calculada com margem errada.
    if (costChanged) {
      await database.marketplacePriceApproval.updateMany({
        where: { productReviewId: id, status: "approved" },
        data: { status: "stale", invalidatedAt: new Date() }
      });
    }
  });

  return NextResponse.json({ ok: true, cost });
}
```

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/product-cost-route.test.ts`
Expected: PASS.

- [ ] **Step 5: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 6: Commit**

```bash
git add app/api/products/[id]/cost/route.ts tests/product-cost-route.test.ts
git commit -m "feat(pricing): rota de edicao de custo por productReviewId (grade de preco manual)"
```

---

### Task 7: `ManualPriceGrid.tsx` — coluna "Custo" editável com salvamento automático

**Files:**
- Modify: `components/ManualPriceGrid.tsx`

**Interfaces:**
- Consumes: `PUT /api/products/[id]/cost` (Task 6).
- Produces: `ManualPriceGrid` continua com a mesma assinatura de props pra quem já a usa (`components/MlPricingPanel.tsx`, `components/TikTokPricingPanel.tsx`, `components/ShopeePricingPanel.tsx`, `app/precificacao/page.tsx`) — a edição de custo é estado interno do componente, nenhuma prop nova obrigatória.

**Sem teste automatizado dedicado neste task** — confirmado (`vitest.config.ts:9` roda com `environment: "node"`, e `package.json` não tem `@testing-library/react`; não há nenhum precedente de teste de componente `.tsx` no repo). Introduzir jsdom/happy-dom + testing-library só pra este componente é infraestrutura nova fora do escopo do spec. A lógica pura de conversão (`parseBrazilianCost`) já é coberta indiretamente pelos testes da Task 6 (mesmo formato BR aceito pela rota) — a cobertura deste task é `tsc --noEmit` (Step 2) mais a checagem manual do Step 3.

- [ ] **Step 1: Implementar a coluna editável**

Em `components/ManualPriceGrid.tsx`, troque o arquivo inteiro por:

```tsx
"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui";

export type ManualPriceGridProduct = {
  id: string;
  sku: string | null;
  name: string;
  cost: number | null;
  defaultPrice: number | null;
};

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
  const router = useRouter();
  const focusedRowRef = useRef<HTMLTableRowElement>(null);
  const [editedCosts, setEditedCosts] = useState<Record<string, string>>({});
  const [costErrors, setCostErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!focusedProductId || !focusedRowRef.current) return;
    focusedRowRef.current.scrollIntoView?.({ behavior: "smooth", block: "center" });
    focusedRowRef.current.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }, [focusedProductId]);

  async function saveCost(productId: string) {
    const raw = editedCosts[productId];
    if (raw === undefined) return;
    const cost = parseBrazilianCost(raw);
    if (cost == null || cost <= 0) {
      setCostErrors((current) => ({ ...current, [productId]: "Custo inválido." }));
      return;
    }
    try {
      const response = await fetch(`/api/products/${productId}/cost`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cost })
      });
      if (!response.ok) {
        setCostErrors((current) => ({ ...current, [productId]: "Não foi possível salvar o custo." }));
        return;
      }
      setCostErrors((current) => {
        const next = { ...current };
        delete next[productId];
        return next;
      });
      router.refresh();
    } catch {
      setCostErrors((current) => ({ ...current, [productId]: "Não foi possível salvar o custo." }));
    }
  }

  return (
    <div
      className="mt-4 max-h-80 overflow-y-auto rounded-card border"
      style={{ borderColor: "var(--line)", background: "var(--panel)" }}
    >
      <table className="w-full text-left text-sm">
        <thead style={{ background: "var(--panel-inset)" }}>
          <tr>
            <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Produto / SKU</th>
            <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Custo</th>
            <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Preço manual</th>
          </tr>
        </thead>
        <tbody>
          {products.map((product) => (
            <tr
              key={product.id}
              ref={product.id === focusedProductId ? focusedRowRef : undefined}
              aria-current={product.id === focusedProductId ? "true" : undefined}
              className="border-t"
              style={{
                borderColor: "var(--line)",
                background: product.id === focusedProductId
                  ? "color-mix(in srgb, var(--neon) 10%, transparent)"
                  : undefined
              }}
            >
              <td className="px-3 py-2">
                <p className="font-medium" style={{ color: "var(--ink)" }}>{product.name}</p>
                <p className="text-xs" style={{ color: "var(--muted)" }}>{product.sku || "Sem SKU"}</p>
              </td>
              <td className="px-3 py-2">
                <Input
                  aria-label={`Custo de ${product.name}`}
                  className="h-9 w-28 tabular-nums"
                  inputMode="decimal"
                  value={
                    editedCosts[product.id] ??
                    (product.cost != null ? String(product.cost) : "")
                  }
                  onChange={(event) => setEditedCosts((current) => ({
                    ...current,
                    [product.id]: event.target.value
                  }))}
                  onBlur={() => void saveCost(product.id)}
                />
                {costErrors[product.id] && (
                  <p className="mt-1 text-xs text-[color:var(--danger)]" role="alert">
                    {costErrors[product.id]}
                  </p>
                )}
              </td>
              <td className="px-3 py-2">
                <Input
                  aria-label={`Preço manual de ${product.name}`}
                  className="h-9 w-32 tabular-nums"
                  inputMode="decimal"
                  value={
                    prices[product.id] ??
                    (product.defaultPrice != null ? String(product.defaultPrice) : "")
                  }
                  onChange={(event) => onChange(product.id, event.target.value)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function parseBrazilianCost(value: string): number | null {
  const compact = value.trim().replace(/[^\d,.-]/g, "");
  if (!compact) return null;
  const normalized = compact.includes(",")
    ? compact.replace(/\./g, "").replace(",", ".")
    : compact;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}
```

Nota: `money(product.cost)` (exibição read-only) e o `import { money } from "@/lib/utils"` que só ele usava foram removidos — a formatação de exibição não é mais necessária porque o campo agora é sempre um `Input` editável (mesmo padrão da coluna "Preço manual" ao lado, que também não usa `money()` na exibição).

- [ ] **Step 2: Checar tipos**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 3: Checagem manual (sem servidor completo, leitura do componente)**

Releia o componente resultante e confirme visualmente contra o spec: a coluna "Custo" usa o mesmo `Input`/estilo da coluna "Preço manual" ao lado; produto com `cost: null` renderiza o input vazio (nunca "null"/"0"); `onBlur` chama `saveCost` que faz `PUT /api/products/{id}/cost`; erro de salvamento mostra aviso inline na própria linha (`role="alert"`) sem impedir edição das outras linhas. Se o dev server (`npm run dev`) estiver disponível nesta sessão, abra `/precificacao` com um projeto que tenha produto sem custo e confirme visualmente (editar custo, sair do campo, ver o valor persistir após `router.refresh()`); se não for possível testar ao vivo nesta sessão, deixe essa checagem visual anotada pro usuário confirmar depois do deploy (mesmo padrão já usado no plano de patch-notes).

- [ ] **Step 4: Commit**

```bash
git add components/ManualPriceGrid.tsx
git commit -m "feat(pricing): coluna Custo editavel na grade de preco manual (salva ao sair do campo)"
```

---

### Task 8: Verificação final e regressão completa

**Files:** nenhum arquivo novo — task de verificação.

- [ ] **Step 1: Rodar a suíte de testes completa**

Run: `npx vitest run`
Expected: todos os testes passam (nenhuma regressão nos testes já existentes das 3 rotas, das duas tabelas de resultado, da view de decisão ML, e da rota de custo original).

- [ ] **Step 2: Checar tipos do projeto inteiro**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 3: Revisão manual rápida (sem subir servidor) — checklist do spec**

Confirme lendo o diff acumulado (`git diff main --stat` se estiver em branch/worktree separado) que:
- As 3 rotas de geração bloqueiam por falta de custo só quando `mode !== "manual"`.
- `TikTokPricingTable`/`ShopeePricingTable` mostram preço/taxas mesmo sem custo, com lucro/margem como "—".
- A nova rota `app/api/products/[id]/cost/route.ts` espelha a lógica de `app/api/pricing/results/[id]/cost/route.ts`.
- `ManualPriceGrid` tem a coluna "Custo" editável com salvamento automático ao sair do campo.

Nenhum commit adicional necessário neste task — é só a checagem final antes do merge (a cargo de `finishing-a-development-branch`).
