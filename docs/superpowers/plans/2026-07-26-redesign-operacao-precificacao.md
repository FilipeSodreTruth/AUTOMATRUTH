# Redesign da Operacao de Precificacao Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transformar a pagina de precificacao em uma central de decisao por produto, com custo, mercado, preco recomendado, lucro e estado visiveis em uma unica leitura.

**Architecture:** A pagina continua carregando a rodada e os concorrentes no servidor, mas passa os resultados para uma tabela client-side filtravel. Um modulo puro concentra a classificacao e o calculo do lucro por venda para que componentes e testes compartilhem a mesma semantica. Configuracao e captura de concorrentes preservam as APIs existentes, apenas com hierarquia nova.

**Tech Stack:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, Lucide React, Vitest.

## Global Constraints

- Nao alterar a formula do motor de precificacao nem contratos de API Mercado Livre.
- Lucro por venda = preco sugerido - custo - comissao ML ja calculada - frete; exibir `--` quando faltar insumo.
- Mediana de concorrentes e referencia de mercado, nao entrada para alterar o preco sugerido.
- Usar componentes e tokens existentes (`Panel`, `Chip`, `Button`, `Input`, `Select`).
- Importacao avulsa fica fechada por padrao quando houver projeto aberto.
- Preservar extensao, selecao e atualizacao de concorrentes.
- Testar primeiro cada comportamento e fazer verificacao visual em navegador visivel antes do push.

---

## File Structure

- Create: `lib/pricing-decision-view.ts` - modelo de decisao e calculo de lucro/situacao.
- Create: `components/PricingDecisionTable.tsx` - filtros, tabela desktop e linhas expansivas/mobile.
- Create: `tests/pricing-decision-view.test.ts` - calculo e classificacao sem React.
- Create: `tests/pricing-decision-table.test.tsx` - filtros e leitura principal.
- Modify: `components/MlPricingPanel.tsx` - faixa compacta de regras, preservando geracao.
- Modify: `components/PricingImportForm.tsx` - modo compacto para fluxo secundario.
- Modify: `components/PricingExtensionInstall.tsx` - apoio de instalacao junto aos concorrentes.
- Modify: `app/precificacao/page.tsx` - nova hierarquia da pagina.
- Modify: `tests/pricing-page-competitor-query.test.ts` - composicao SSR e consulta existente.

### Task 1: Modelo testavel de decisao de preco

**Files:**
- Create: `lib/pricing-decision-view.ts`
- Create: `tests/pricing-decision-view.test.ts`

**Interfaces:**
- Consumes: `cost`, `suggestedPrice`, `marketplaceFeeAmount`, `shippingCostAmount`, `competitorAverage`, `competitorCount`, `desiredMarginPercent`, `status`, `error` e `competitivenessStatus` de `PricingRun.results`.
- Produces: `toPricingDecision(input: PricingDecisionInput): PricingDecision`, com `profit`, `status`, `statusTone` e `marketLabel`.

- [ ] **Step 1: Write the failing test**

```ts
it("calcula lucro liquido sem contar a taxa fixa duas vezes", () => {
  const decision = toPricingDecision({
    status: "ok", error: null, cost: 20, suggestedPrice: 50,
    marketplaceFeeAmount: 12, shippingCostAmount: 5,
    competitorAverage: 48, competitorCount: 3,
    desiredMarginPercent: 26, competitivenessStatus: "acima do mercado"
  });

  expect(decision.profit).toBe(13);
  expect(decision.status).toBe("Acima do mercado");
});

it("nao inventa lucro quando o custo esta ausente", () => {
  expect(toPricingDecision({ status: "ok", error: null, cost: null, suggestedPrice: 50,
    marketplaceFeeAmount: 12, shippingCostAmount: 5, competitorAverage: null,
    competitorCount: 0, desiredMarginPercent: null, competitivenessStatus: "sem concorrente" }).profit).toBeNull();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/pricing-decision-view.test.ts`

Expected: FAIL because `@/lib/pricing-decision-view` does not exist.

- [ ] **Step 3: Write minimal implementation**

```ts
export type PricingDecisionInput = {
  status: string; error: string | null; cost: number | null; suggestedPrice: number | null;
  marketplaceFeeAmount: number | null; shippingCostAmount: number | null;
  competitorAverage: number | null; competitorCount: number;
  desiredMarginPercent: number | null; competitivenessStatus: string | null;
};

export function toPricingDecision(input: PricingDecisionInput) {
  const profit = input.cost != null && input.suggestedPrice != null
    ? Number((input.suggestedPrice - input.cost - (input.marketplaceFeeAmount || 0) - (input.shippingCostAmount || 0)).toFixed(2))
    : null;
  return { profit, status: classify(input), statusTone: toneFor(input), marketLabel: marketFor(input) };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/pricing-decision-view.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/pricing-decision-view.ts tests/pricing-decision-view.test.ts
git commit -m "feat(precificacao): modelar decisao de preco"
```

### Task 2: Tabela de decisao com busca, filtros e detalhes

**Files:**
- Create: `components/PricingDecisionTable.tsx`
- Create: `tests/pricing-decision-table.test.tsx`

**Interfaces:**
- Consumes: `PricingDecisionInput` e `toPricingDecision` de `lib/pricing-decision-view.ts`.
- Produces: `<PricingDecisionTable results={results} />`, com filtros `all`, `ready`, `market`, `missing-competitors` e `errors`.

- [ ] **Step 1: Write the failing test**

```tsx
it("filtra produtos sem concorrentes sem esconder o custo e o preco recomendado", async () => {
  render(<PricingDecisionTable results={[readyResult, noCompetitorResult]} />);
  await userEvent.click(screen.getByRole("button", { name: "Sem concorrente" }));
  expect(screen.getByText(noCompetitorResult.productName)).toBeVisible();
  expect(screen.queryByText(readyResult.productName)).not.toBeInTheDocument();
  expect(screen.getByText("Lucro por venda")).toBeVisible();
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/pricing-decision-table.test.tsx`

Expected: FAIL because the component does not exist.

- [ ] **Step 3: Write minimal implementation**

Implementar tabela desktop com `Produto`, `Custo`, `Mercado`, `Preco recomendado`, `Lucro por venda`, `Margem` e `Situacao`. No mobile, manter produto, preco e situacao antes da expansao. A expansao mostra faixa de mercado, taxas, frete e `PricingCompetitorReview` para preservar a revisao de anuncios.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/pricing-decision-table.test.tsx tests/pricing-decision-view.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/PricingDecisionTable.tsx tests/pricing-decision-table.test.tsx
git commit -m "feat(precificacao): adicionar tabela de decisao"
```

### Task 3: Faixa compacta de regras da rodada

**Files:**
- Modify: `components/MlPricingPanel.tsx`
- Test: `tests/pricing-page-competitor-query.test.ts`

**Interfaces:**
- Consumes: `projectId` e `POST /api/projects/:projectId/generate-ml-prices`.
- Produces: mesma acao de geracao, em faixa com margem, imposto, reputacao, mensagem e exportacao.

- [ ] **Step 1: Write the failing test**

```ts
it("compoe a area de regras antes da tabela de decisao", () => {
  const source = readFileSync(path.join(process.cwd(), "app/precificacao/page.tsx"), "utf8");
  expect(source.indexOf("<MlPricingPanel")).toBeLessThan(source.indexOf("<PricingDecisionTable"));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/pricing-page-competitor-query.test.ts`

Expected: FAIL because `PricingDecisionTable` is not composed by the page.

- [ ] **Step 3: Write minimal implementation**

Manter `generate()` e seu corpo HTTP. Substituir o painel explicativo por faixa com titulo `Regras desta rodada`, campos compactos, acao primaria `Gerar precificacao` e link de exportacao. A mensagem deve separar processados, pulados e falhas.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/pricing-page-competitor-query.test.ts`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add components/MlPricingPanel.tsx tests/pricing-page-competitor-query.test.ts
git commit -m "refactor(precificacao): compactar regras da rodada"
```

### Task 4: Reordenar a pagina e recolher fluxo avulso

**Files:**
- Modify: `app/precificacao/page.tsx`
- Modify: `components/PricingImportForm.tsx`
- Modify: `components/PricingExtensionInstall.tsx`
- Modify: `tests/pricing-page-competitor-query.test.ts`

**Interfaces:**
- Consumes: `<MlPricingPanel>`, `<PricingDecisionTable>`, `<PricingCompetitorSetQueue>`, `<PricingExtensionInstall>` e `<PricingImportForm>`.
- Produces: ordem `cabecalho -> regras -> resumo/tabela -> concorrentes -> importacao avulsa`.

- [ ] **Step 1: Write the failing test**

```ts
it("mantem importacao avulsa fechada no projeto e concorrentes apos a tabela", () => {
  const source = readFileSync(path.join(process.cwd(), "app/precificacao/page.tsx"), "utf8");
  expect(source).toContain("<details");
  expect(source.indexOf("<PricingDecisionTable")).toBeLessThan(source.indexOf("<PricingCompetitorSetQueue"));
  expect(source.indexOf("<PricingCompetitorSetQueue")).toBeLessThan(source.indexOf("<PricingImportForm"));
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/pricing-page-competitor-query.test.ts`

Expected: FAIL because the current page renders the import before competitors and has no `<details>` wrapper.

- [ ] **Step 3: Write minimal implementation**

Substituir a grade `PricingResultCard` por `PricingDecisionTable`. Derivar contadores com `toPricingDecision` e passá-los como atalhos de filtro. Manter estado vazio quando nao ha rodada. Envolver `PricingImportForm` em `<details><summary>Precificar planilha avulsa</summary></details>` com projeto e mantê-la aberta sem projeto. Posicionar a instalacao da extensao diretamente acima de `PricingCompetitorSetQueue`. Adicionar `compact?: boolean` a `PricingImportForm` para ocultar copy duplicada, sem alterar parsing ou APIs.

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/pricing-page-competitor-query.test.ts tests/pricing-decision-table.test.tsx`

Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add app/precificacao/page.tsx components/PricingImportForm.tsx components/PricingExtensionInstall.tsx tests/pricing-page-competitor-query.test.ts
git commit -m "feat(precificacao): reorganizar fluxo operacional"
```

### Task 5: Verificacao integrada e visual

**Files:**
- Modify only if tests or visual inspection identify a concrete defect in Tasks 1-4.

- [ ] **Step 1: Run automated verification**

Run: `npx vitest run tests/pricing-decision-view.test.ts tests/pricing-decision-table.test.tsx tests/pricing-page-competitor-query.test.ts tests/pricing-competitor-set-queue.test.ts && npm run build`

Expected: all tests and the Next.js build PASS.

- [ ] **Step 2: Run visible browser verification**

Start `npm run dev` if needed, open `/precificacao` in headed Playwright, then capture desktop `1440x1000` and mobile `390x844`. Confirm desktop shows product, preco recomendado, lucro e situacao in the table; confirm mobile shows product, price and status before expansion; open one row and confirm market, fees and competitors render.

- [ ] **Step 3: Correct demonstrated defects with a failing test first**

For each behavioral defect, add a focused Vitest assertion, run it red, make the smallest implementation/style correction, rerun green and repeat the affected viewport check.

- [ ] **Step 4: Commit and push verified work**

```bash
git add app/precificacao/page.tsx components lib tests docs/superpowers/plans/2026-07-26-redesign-operacao-precificacao.md
git commit -m "feat(precificacao): centralizar decisao de preco"
git push origin main
```

## Self-Review

- Spec coverage: Tasks 1-2 implement lucro, situacao, mercado, filtros, tabela e mobile; Task 3 implementa regras; Task 4 move concorrentes e importacao; Task 5 checa desktop/mobile, testes e build.
- Placeholder scan: no tasks contain TBD/TODO or an unspecified implementation step.
- Type consistency: `PricingDecisionInput` is introduced before `PricingDecisionTable`; the table is composed only after it exists; API signatures are preserved.
