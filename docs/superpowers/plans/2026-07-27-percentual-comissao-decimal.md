# Percentual Decimal da Comissão Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Exibir a alíquota decimal oficial da comissão sem arredondá-la para um inteiro.

**Architecture:** Manter o formatador inteiro existente para margens e introduzir um formatador brasileiro dedicado à comissão. O rótulo da comissão consumirá esse formatador, sem alterar nenhum valor financeiro ou fluxo de cotação.

**Tech Stack:** TypeScript, React 19, Next.js 15, Vitest.

## Global Constraints

- Preservar até duas casas decimais significativas na comissão.
- Usar vírgula como separador decimal.
- Não acrescentar zeros desnecessários.
- Não alterar comissão, frete, recebível, lucro ou margem.
- Não alterar a formatação atual da margem.

---

### Task 1: Formatação decimal da comissão

**Files:**
- Modify: `components/PricingDecisionTable.tsx:600-610`
- Test: `tests/pricing-decision-table.test.ts`

**Interfaces:**
- Produces: `formatCommissionPercent(value: number): string`
- Produces: `feeLabel(amount: number | null, percentValue?: number | null, fixedAmount?: number | null): string`

- [ ] **Step 1: Escrever os testes que reproduzem o arredondamento**

Adicionar as importações de `feeLabel` e `formatCommissionPercent` em
`tests/pricing-decision-table.test.ts` e incluir:

```ts
describe("formatCommissionPercent", () => {
  it("preserva a aliquota decimal oficial com separador brasileiro", () => {
    expect(formatCommissionPercent(10.5)).toBe("10,5%");
    expect(formatCommissionPercent(10.55)).toBe("10,55%");
  });

  it("nao acrescenta casas decimais a uma aliquota inteira", () => {
    expect(formatCommissionPercent(12)).toBe("12%");
  });
});

describe("feeLabel", () => {
  it("combina valor, aliquota decimal e tarifa fixa sem arredondar a aliquota", () => {
    expect(feeLabel(24.55, 10.5, 2)).toBe("R$ 24,55 · 10,5% · + R$ 2,00");
  });
});
```

- [ ] **Step 2: Executar o teste e confirmar a falha esperada**

Executar:

```bash
npx vitest run tests/pricing-decision-table.test.ts
```

Resultado esperado: falha de importação ou asserção porque
`formatCommissionPercent` ainda não existe e `feeLabel` ainda não é exportado.

- [ ] **Step 3: Implementar a correção mínima**

Em `components/PricingDecisionTable.tsx`, manter `percent` inalterado e adicionar:

```ts
export function formatCommissionPercent(value: number) {
  return `${value.toLocaleString("pt-BR", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  })}%`;
}
```

Exportar `feeLabel` e trocar somente a formatação da alíquota:

```ts
export function feeLabel(amount: number | null, percentValue?: number | null, fixedAmount?: number | null) {
  const parts = [money(amount)];
  if (typeof percentValue === "number" && percentValue > 0) {
    parts.push(formatCommissionPercent(percentValue));
  }
  if (typeof fixedAmount === "number" && fixedAmount > 0) parts.push(`+ ${money(fixedAmount)}`);
  return parts.join(" · ");
}
```

- [ ] **Step 4: Executar os testes focados**

Executar:

```bash
npx vitest run tests/pricing-decision-table.test.ts tests/pricing-decision-table-component.test.ts
```

Resultado esperado: todos os testes passam.

- [ ] **Step 5: Executar a verificação do projeto**

Executar:

```bash
npm test
npm run build
```

Resultado esperado: suíte completa e build passam sem novos erros.

- [ ] **Step 6: Validar visualmente no Chrome visível**

No cartão do produto `PF8416`, confirmar com Playwright conectado ao Chrome já
aberto que a comissão aparece como `R$ 24,55 · 10,5%`. Confirmar também que
frete `R$ 68,65` e recebível `R$ 140,60` não mudaram.

- [ ] **Step 7: Registrar a implementação**

```bash
git add components/PricingDecisionTable.tsx tests/pricing-decision-table.test.ts
git commit -m "fix(pricing): exibir comissao decimal"
```
