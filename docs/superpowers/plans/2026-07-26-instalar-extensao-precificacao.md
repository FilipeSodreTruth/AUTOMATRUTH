# Instalação da Extensão na Precificação Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Exibir o download da extensão Chrome no fluxo de concorrentes da Precificação.

**Architecture:** Um componente cliente pequeno renderiza o acesso para `/api/extension/download`. A página de Precificação o monta apenas quando há projeto atual, antes da fila de concorrentes.

**Tech Stack:** Next.js, React, TypeScript, Lucide, Vitest.

## Global Constraints

- Reutilizar `/api/extension/download`.
- Não alterar o formato ZIP nem a instalação manual do Chrome.
- Não mostrar o acesso sem projeto selecionado.

---

### Task 1: Faixa de Instalação da Extensão

**Files:**
- Create: `components/PricingExtensionInstall.tsx`
- Modify: `app/precificacao/page.tsx`
- Modify: `tests/pricing-page-competitor-query.test.ts`

**Interfaces:**
- Produces: `PricingExtensionInstall`, componente sem props que aponta para `/api/extension/download`.
- Consumes: `currentProject` em `PricingPage`.

- [ ] **Step 1: Write the failing test**

```ts
it("monta o acesso de instalacao da extensao apenas com projeto aberto", () => {
  expect(source).toContain("PricingExtensionInstall");
  expect(source).toContain("currentProject && <PricingExtensionInstall />");
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/pricing-page-competitor-query.test.ts`

Expected: FAIL because the component does not exist or is not mounted.

- [ ] **Step 3: Write minimal implementation**

```tsx
export function PricingExtensionInstall() {
  return <a href="/api/extension/download">Baixar extensão (.zip)</a>;
}
```

Use `Chrome` and `Download` from Lucide, and place the component immediately before `PricingCompetitorSetQueue` behind `currentProject`.

- [ ] **Step 4: Run verification**

Run: `npx vitest run tests/pricing-page-competitor-query.test.ts && npx tsc --noEmit && npm run build`

Expected: all commands exit 0.

- [ ] **Step 5: Commit**

```bash
git add components/PricingExtensionInstall.tsx app/precificacao/page.tsx tests/pricing-page-competitor-query.test.ts
git commit -m "feat(precificacao): expor instalacao da extensao"
```
