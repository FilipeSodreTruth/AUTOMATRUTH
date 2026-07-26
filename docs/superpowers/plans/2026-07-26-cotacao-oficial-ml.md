# Cotacao Oficial ML Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Calcular Clássico e Premium com taxas e frete cotados pela API oficial do Mercado Livre.

**Architecture:** Um módulo de cotação recebe categoria, dimensões, logística e tipo de anúncio. Ele chama `listing_prices` para a taxa de venda e `shipping_options/free` para o custo estimado de envio, retornando um cenário auditável. A rodada persiste os dois cenários e a UI compara venda, recebível e lucro.

**Tech Stack:** Next.js, Prisma, Mercado Livre API, Vitest.

## Global Constraints

- Usar `sale_fee_amount` da API como custo total de venda; não recompor por porcentagem.
- Usar `coverage.all_country.list_cost` da cotação de frete como estimativa do vendedor.
- Não assumir frete grátis apenas por preço: a simulação envia `free_shipping` e registra a origem da regra.
- Manter `senders[].cost` como fonte para conciliação futura de pedidos reais.

---

### Task 1: Cotação oficial de cenário

**Files:**
- Create: `lib/ml-pricing-scenarios.ts`
- Test: `tests/ml-pricing-scenarios.test.ts`

**Interfaces:**
- Produces `quoteMlPricingScenario(input)` com `saleFeeAmount`, `shippingCostAmount`, `buyerFreeShipping`, `listingTypeId`, `quoteConfidence` e contexto ausente.

- [ ] Escrever teste que exige `listing_prices` com tipo/categoria/preço/logística e usa `sale_fee_amount`.
- [ ] Executar `npx vitest run tests/ml-pricing-scenarios.test.ts` e confirmar falha.
- [ ] Implementar cotação autenticada e consultar frete com `free_shipping=true/false` quando houver dimensões e usuário ML.
- [ ] Executar o teste e confirmar aprovação.

### Task 2: Motor e persistência de ambos os cenários

**Files:**
- Modify: `lib/pricing-engine.ts`
- Modify: `app/api/projects/[id]/generate-ml-prices/route.ts`
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20260726130000_pricing_scenario_quote_context/migration.sql`
- Test: `tests/generate-ml-prices-route-engine-integration.test.ts`

**Interfaces:**
- Consumes `quoteMlPricingScenario`.
- Produces `PricingListingScenario` para `gold_special` e `gold_pro` com lucro e margem líquidos.

- [ ] Escrever teste para persistir dois cenários por produto.
- [ ] Executar teste e confirmar falha.
- [ ] Calcular `lucro = preço - sale_fee_amount - frete vendedor - imposto - extras - custo` e persistir ambos.
- [ ] Executar o teste e confirmar aprovação.

### Task 3: Comparação operacional na precificação

**Files:**
- Modify: `components/PricingDecisionTable.tsx`
- Modify: `app/precificacao/page.tsx`
- Test: `tests/pricing-decision-table.test.ts`

**Interfaces:**
- Consumes cenários persistidos e expõe escolha ativa, comparação Clássico/Premium e condição de frete.

- [ ] Escrever teste para mapear e exibir os dois cenários sem duplicar comissão e taxa fixa.
- [ ] Executar teste e confirmar falha.
- [ ] Implementar comparação compacta e memória de cálculo baseada no cenário ativo.
- [ ] Executar teste e confirmar aprovação.

### Task 4: Verificação e deploy

- [ ] Executar `npm test`.
- [ ] Executar `npm run build`.
- [ ] Conferir `git diff --check`.
- [ ] Commitar e enviar `main`.
