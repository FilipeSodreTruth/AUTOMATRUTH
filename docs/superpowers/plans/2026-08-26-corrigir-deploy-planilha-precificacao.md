# Corrigir Deploy da Planilha de Precificação Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer a planilha nova compilar no build de produção e impedir que futuras PRs mesclem Route Handlers inválidos.

**Architecture:** A consulta paginada sai do Route Handler e vira um módulo de dados reutilizável em `lib/`. A rota conserva somente os exports aceitos pelo Next.js, enquanto a CI passa a executar o mesmo `npm run build` usado pelo Docker/EasyPanel.

**Tech Stack:** Next.js 15 Route Handlers, TypeScript, Prisma 5, Vitest, GitHub Actions.

## Global Constraints

- Não alterar fórmulas, aparência ou regras financeiras da planilha.
- Preservar três abas e as 21 colunas da aba Mercado Livre.
- Preservar a paginação do histórico em blocos de 500.
- Não tocar em códigos de barras nem na exclusão em lote de produtos.

---

### Task 1: Tornar os exports da rota compatíveis com Next.js

**Files:**
- Create: `lib/pricing-sheet-results.ts`
- Modify: `app/api/projects/[id]/pricing-sheet/route.ts`
- Modify: `tests/pricing-sheet-route.test.ts`

**Interfaces:**
- Consumes: `prisma.pricingProductResult.findMany` e `latestResultPerProduct`.
- Produces: `latestResultsForMarketplace(projectId: string, marketplace: string)` exportada por `lib/pricing-sheet-results.ts`.
- Route exports permitidos após a mudança: `GET` e `dynamic`.

- [ ] **Step 1: Escrever a regressão que rejeita exports extras na rota**

Adicionar ao teste:

```ts
import * as pricingSheetRoute from "@/app/api/projects/[id]/pricing-sheet/route";

it("expoe somente campos aceitos pelo contrato de Route Handler", () => {
  expect(Object.keys(pricingSheetRoute).sort()).toEqual(["GET", "dynamic"]);
});
```

- [ ] **Step 2: Executar o teste e confirmar RED**

Run: `npm test -- --run tests/pricing-sheet-route.test.ts`

Expected: FAIL mostrando `latestResultsForMarketplace` como export inesperado.

- [ ] **Step 3: Extrair a consulta paginada para `lib/`**

Mover sem alterar a lógica:

```ts
import { prisma } from "@/lib/prisma";
import { latestResultPerProduct } from "@/lib/pricing-sheet";

const HISTORY_PAGE_SIZE = 500;

export async function latestResultsForMarketplace(
  projectId: string,
  marketplace: string
) {
  const selected = new Map<string, {
    id: string;
    productReviewId: string | null;
    sku: string | null;
    productName: string;
    suggestedPrice: number | null;
    createdAt: Date;
  }>();
  let cursor: string | undefined;

  for (;;) {
    const page = await prisma.pricingProductResult.findMany({
      where: { pricingRun: { projectId, marketplace } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: HISTORY_PAGE_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        productReviewId: true,
        sku: true,
        productName: true,
        suggestedPrice: true,
        createdAt: true
      }
    });
    if (!page.length) break;
    for (const result of page) {
      const key = result.productReviewId || result.sku || result.productName;
      const current = selected.get(key);
      if (!current || (current.suggestedPrice == null && result.suggestedPrice != null)) {
        selected.set(key, result);
      }
    }
    if (page.length < HISTORY_PAGE_SIZE) break;
    cursor = page[page.length - 1].id;
  }

  const ids = [...selected.values()].map((result) => result.id);
  if (!ids.length) return [];
  return latestResultPerProduct(await prisma.pricingProductResult.findMany({
    where: { id: { in: ids } },
    include: { scenarios: true }
  }));
}
```

O novo módulo importa `prisma` e `latestResultPerProduct`. A rota importa o helper do novo módulo e remove sua declaração local. O teste importa o helper de `@/lib/pricing-sheet-results`.

- [ ] **Step 4: Executar testes focados e confirmar GREEN**

Run: `npm test -- --run tests/pricing-sheet-route.test.ts tests/pricing-sheet.test.ts`

Expected: 38 testes passando e nenhum export inesperado.

- [ ] **Step 5: Commit**

```bash
git add app/api/projects/[id]/pricing-sheet/route.ts lib/pricing-sheet-results.ts tests/pricing-sheet-route.test.ts
git commit -m "fix(precificacao): permite build da planilha nova"
```

### Task 2: Fazer a CI validar o build real do Docker

**Files:**
- Modify: `.github/workflows/ci.yml`

**Interfaces:**
- Consumes: script `npm run build` já definido em `package.json`.
- Produces: gate de CI que executa Prisma generate + Next.js production build.

- [ ] **Step 1: Adicionar o build à CI**

Após os testes existentes, adicionar:

```yaml
      - run: npm run build
```

Não remover `npx tsc --noEmit` nem `npm test`; o build é uma proteção adicional contra contratos específicos do Next.js.

- [ ] **Step 2: Executar o build com acesso de rede**

Run: `npm run build`

Expected: `Compiled successfully`, geração das páginas concluída e exit code 0.

- [ ] **Step 3: Executar a suíte completa**

Run: `npm test -- --run`

Expected: todos os arquivos e testes passando.

- [ ] **Step 4: Validar tipos e diff**

Run: `npx tsc --noEmit && git diff --check`

Expected: exit code 0 sem erros.

- [ ] **Step 5: Commit**

```bash
git add .github/workflows/ci.yml
git commit -m "ci: valida build de producao"
```

### Task 3: Revisar, integrar e conferir a produção

**Files:**
- No production file changes expected.

**Interfaces:**
- Consumes: branch `fix/planilha-deploy` validada.
- Produces: PR mesclada e planilha nova disponível no EasyPanel após deploy.

- [ ] **Step 1: Revisar o diff final**

Run: `git diff origin/main...HEAD --check && git status --short`

Expected: apenas spec, plano, módulo, rota, teste e workflow alterados; worktree limpa após commits.

- [ ] **Step 2: Enviar branch e abrir PR**

```bash
git push -u origin fix/planilha-deploy
gh pr create --base main --head fix/planilha-deploy --title "Corrige deploy da planilha de precificação" --body-file /tmp/pr-body.md
```

- [ ] **Step 3: Aguardar CI e mesclar**

Run: `gh pr checks --watch`

Expected: typecheck, testes e `npm run build` aprovados antes do merge.

- [ ] **Step 4: Após o deploy do EasyPanel, baixar o Excel de produção**

Validar literalmente:

```text
Abas: Mercado Livre, Shopee, TikTok Shop
Mercado Livre: 21 colunas
Colunas incluem: Categoria, Cenário, Comissão, Preço de venda, Margem desejada,
Preço p/ margem desejada, Concorrente mín., médio e máx.
```

Expected: a produção não entrega mais a versão antiga de seis colunas.
