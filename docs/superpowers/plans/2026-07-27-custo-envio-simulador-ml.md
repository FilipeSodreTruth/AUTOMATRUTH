# Custo de envio completo no simulador ML Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer o simulador usar o custo final oficial de envio de cada escolha e impedir que frete pago apareca como alternativa quando o Mercado Livre exigir gratuidade.

**Architecture:** A integracao oficial continuara centralizada em `lib/ml-official-pricing-quote.ts`. Ela enviara o contexto completo, usara `list_cost` como unico custo financeiro e manterá `promoted_amount` apenas como metadado; a interface existente consumira a obrigatoriedade oficial sem regra fixa por preco.

**Tech Stack:** Next.js 15, React 19, TypeScript, Vitest, Playwright visivel, APIs oficiais Mercado Livre.

## Global Constraints

- Preservar os hotfixes de Prisma, migration, `listing_prices` objeto e autorizacao de rodada avulsa.
- Nao zerar o custo quando o comprador paga.
- Nao usar `promoted_amount` como custo financeiro.
- Nao fabricar diferenca quando a API retornar custos iguais.
- Nao usar a conta tecnica como contexto comercial.
- Nao alterar ou publicar o anuncio aberto no Mercado Livre.
- Manter o navegador visivel aberto ate a verificacao terminar.

---

## File Structure

- Modify: `tests/ml-official-pricing-quote.test.ts` - regressao do contrato oficial de envio.
- Modify: `lib/ml-official-pricing-quote.ts` - consulta completa e selecao correta do custo.
- Modify only if a failing integration test proves necessary: `components/PricingDecisionTable.tsx` - apresentacao da obrigatoriedade ja devolvida pelo backend.
- Modify: `docs/superpowers/plans/2026-07-27-custo-envio-simulador-ml.md` - marcar passos executados.

### Task 1: Corrigir o contrato da cotacao oficial

**Files:**
- Modify: `tests/ml-official-pricing-quote.test.ts`
- Modify: `lib/ml-official-pricing-quote.ts`

**Interfaces:**
- Consumes: `quoteOfficialMlScenario(input: OfficialMlScenarioQuoteInput)`.
- Produces: `OfficialMlScenarioQuote.shippingCostAmount` igual ao `list_cost` da resposta correspondente e metadados de desconto separados.

- [x] **Step 1: Escrever os testes que falham**

Alterar o teste que hoje espera `promoted_amount` como custo e adicionar uma
comparacao literal equivalente ao simulador:

```ts
it("usa o list_cost final nos dois estados e preserva o valor base como metadata", async () => {
  // frete gratis: list_cost 13.25, promoted_amount 26.5
  // frete pago: list_cost 7.85, promoted_amount 11.21
  expect(freeQuote.shippingCostAmount).toBe(13.25);
  expect(freeQuote.shippingPromotedAmount).toBe(26.5);
  expect(paidQuote.shippingCostAmount).toBe(7.85);
  expect(paidQuote.shippingPromotedAmount).toBe(11.21);
});
```

No teste de contexto, exigir:

```ts
expect.objectContaining({
  verbose: true,
  free_shipping: false
})
```

Mudancas de producao que esses testes capturam: remover `verbose=true`, voltar a
usar `promoted_amount` como cobranca ou reutilizar o custo de uma escolha na outra.

- [x] **Step 2: Executar o RED**

Run:

```bash
npx vitest run tests/ml-official-pricing-quote.test.ts
```

Expected: FAIL porque `verbose` nao e enviado e o frete gratis usa
`promoted_amount`.

- [x] **Step 3: Implementar a mudanca minima**

Em `shippingQuery`, adicionar:

```ts
verbose: true
```

Ao normalizar a resposta, manter:

```ts
shippingCostAmount: listCost,
shippingPromotedAmount: promotedAmount
```

Manter a deteccao existente de `discount.type === "mandatory"` e dos campos
`mandatory_free_shipping`.

- [x] **Step 4: Executar o GREEN e regressao do motor**

Run:

```bash
npx vitest run tests/ml-official-pricing-quote.test.ts tests/ml-pricing-scenarios.test.ts tests/pricing-decision-table.test.ts
```

Expected: todos passam; se um teste antigo esperava cobranca pelo valor-base,
atualizar apenas essa expectativa para o contrato oficial.

- [ ] **Step 5: Commit**

```bash
git add lib/ml-official-pricing-quote.ts tests/ml-official-pricing-quote.test.ts docs/superpowers/plans/2026-07-27-custo-envio-simulador-ml.md
git commit -m "fix(pricing): usar custo final oficial de envio"
```

### Task 2: Verificar os fluxos financeiros e a interface

**Files:**
- Test: `tests/ml-pricing-scenarios.test.ts`
- Test: `tests/pricing-decision-table.test.ts`
- Modify only if proven by a failing test: `components/PricingDecisionTable.tsx`

**Interfaces:**
- Consumes: cenarios com `buyerFreeShipping`, `mandatoryFreeShipping`,
  `shippingCostAmount`, `netReceivable`, `netProfit` e `netMarginPercent`.
- Produces: apresentacao exclusiva da combinacao atual e seletor bloqueado para
  gratuidade oficial obrigatoria.

- [x] **Step 1: Confirmar a regressao financeira literal**

Adicionar somente se a cobertura atual nao exercer o comportamento:

```ts
expect(paid.netReceivable - free.netReceivable).toBe(5.4);
expect(paid.shippingCostAmount).toBe(7.85);
expect(free.shippingCostAmount).toBe(13.25);
```

O teste deve usar `evaluateMlPriceScenario` com tarifa de venda constante de
R$ 11,90 e preco R$ 70, verificando tambem lucro e margem.

- [x] **Step 2: Confirmar a obrigatoriedade**

Executar os testes que garantem que uma resposta com
`mandatoryFreeShipping: true` promove a escolha efetiva e que o cenario pago
nao e reaproveitado.

Run:

```bash
npx vitest run tests/ml-pricing-scenarios.test.ts tests/pricing-decision-table.test.ts
```

Expected: PASS. Alterar o componente somente se esse contrato falhar.

- [x] **Step 3: Verificar TypeScript e conjunto focado**

Run:

```bash
npx tsc --noEmit
npx vitest run tests/ml-official-pricing-quote.test.ts tests/ml-pricing-scenarios.test.ts tests/pricing-decision-table.test.ts tests/pricing-simulate-route.test.ts
```

Expected: TypeScript sem erros e todos os testes focados aprovados.

### Task 3: Publicar e validar em producao

**Files:**
- No code changes unless production evidence exposes a new defect.

**Interfaces:**
- Produces: commit em `origin/main`, deploy terminal `success` e evidencias do simulador visivel.

- [ ] **Step 1: Push**

```bash
git push origin main
```

- [ ] **Step 2: Acompanhar o deploy**

Usar Playwright conectado ao Chrome visivel e confirmar no EasyPanel que o
commit termina com estado `success`. Nao fechar nenhuma aba.

- [ ] **Step 3: Validar cenario opcional**

No AutoMaTruth, simular um produto elegivel abaixo de R$ 79 e confirmar:

- a requisicao muda `buyerFreeShipping`;
- a cotacao paga e a gratis exibem seus `list_cost` correspondentes;
- o delta do custo altera recebivel, lucro e margem pelo mesmo valor;
- a resposta usada e a mais recente.

- [ ] **Step 4: Validar cenario obrigatorio**

Simular um produto elegivel acima do limite oficial e confirmar que a resposta
obrigatoria trava a interface em frete gratis, sem apresentar a cotacao paga
como alternativa valida.

- [ ] **Step 5: Verificar saude e logs**

Confirmar `/api/health` HTTP 200 e ausencia de `P2022`, `P1017`, timeout do pool,
conexao fechada ou `PrismaClientKnownRequestError`.

## Self-Review

- Cobertura: consulta completa, valor financeiro, metadados, obrigatoriedade,
  calculos derivados, deploy e teste visivel estao mapeados.
- Sem placeholders ou novas migrations.
- Os nomes usados correspondem aos tipos e helpers atuais.
