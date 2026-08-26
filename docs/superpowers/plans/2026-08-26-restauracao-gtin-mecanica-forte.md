# Restauração de GTIN da Mecânica Forte Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restaurar os 300 GTINs já reservados da Mecânica Forte e impedir que uma sincronização futura com GTIN vazio apague códigos existentes.

**Architecture:** A rota de sincronização passa a carregar o GTIN atual e usa semântica de patch: valor não vazio substitui, valor vazio preserva. Um script operacional dedicado valida o vínculo dos 300 códigos do pool, oferece dry-run por padrão e aplica a restauração em uma única transação quando chamado com `--apply`.

**Tech Stack:** Next.js App Router, TypeScript, Prisma/PostgreSQL, Vitest.

## Global Constraints

- Não consumir, liberar nem reatribuir códigos do pool.
- Limitar toda mutação de dados ao projeto `cmtabtcbb02g6fhu1embqhawa` (`Mecanica Forte`).
- Preservar todas as outras chaves de `rawSpreadsheetData`.
- GTIN vazio em planilha preserva o atual; remoção manual continua inalterada.
- Não incluir alterações locais não relacionadas em commits.

---

### Task 1: Proteger GTIN existente na sincronização por planilha

**Files:**
- Modify: `tests/sheet-sync-route.test.ts`
- Modify: `app/api/products/sheet-sync/route.ts:25-102`

**Interfaces:**
- Consumes: `normalizeSpreadsheetRow()` e o GTIN atual de `ProductReview`.
- Produces: semântica de patch na rota `POST /api/products/sheet-sync`: GTIN vazio preserva; GTIN preenchido substitui.

- [ ] **Step 1: Escrever o teste de regressão que preserva GTIN quando a planilha vem vazia**

Adicionar o caso:

```ts
it("GTIN em branco preserva o codigo existente", async () => {
  productReviewFindMany.mockResolvedValue([{
    id: "review-1", sku: "100", cost: 20, gtin: "7890508875407",
    rawSpreadsheetData: JSON.stringify({ GTIN: "7890508875407", Nome: "Anterior" })
  }]);

  await POST(request([REQUIRED_ROW]));

  const call = productReviewUpdate.mock.calls[0][0];
  expect(call.data.gtin).toBe("7890508875407");
  expect(JSON.parse(call.data.rawSpreadsheetData).GTIN).toBe("7890508875407");
});
```

- [ ] **Step 2: Rodar o teste e confirmar a falha correta**

Run: `npx vitest run tests/sheet-sync-route.test.ts`

Expected: FAIL porque a implementação atual envia `gtin: null` e grava `sheet.GTIN = ""`.

- [ ] **Step 3: Implementar a preservação mínima**

Incluir `gtin: true` no `findMany`, carregar o valor no mapa `bySku` e calcular:

```ts
const hasGtin = String(norm.GTIN ?? "").trim() !== "";
const newGtin = hasGtin ? norm.GTIN : match.gtin;
if (hasGtin) sheet.GTIN = norm.GTIN;
```

Gravar `gtin: newGtin || null` no update. Remover a atribuição incondicional anterior de `sheet.GTIN`.

- [ ] **Step 4: Rodar o teste focal e confirmar sucesso**

Run: `npx vitest run tests/sheet-sync-route.test.ts`

Expected: todos os testes do arquivo passam.

- [ ] **Step 5: Adicionar cobertura para substituição explícita**

Adicionar um caso em que o produto possui `7890508875407`, a linha traz `7890508883280` e verificar os dois espelhos:

```ts
await POST(request([{ ...REQUIRED_ROW, "GTIN/EAN (Código de Barras)": "7890508883280" }]));
const call = productReviewUpdate.mock.calls[0][0];
expect(call.data.gtin).toBe("7890508883280");
expect(JSON.parse(call.data.rawSpreadsheetData).GTIN).toBe("7890508883280");
```

- [ ] **Step 6: Rodar novamente o teste focal**

Run: `npx vitest run tests/sheet-sync-route.test.ts`

Expected: todos os testes passam, incluindo preservação e substituição.

### Task 2: Restaurar os 300 códigos reservados

**Files:**
- Create: `scripts/restore-mecanica-forte-gtins.ts`

**Interfaces:**
- Consumes: `BarcodePoolCode` com `assignedProjectId`, `assignedProductReviewId`, `assignedProductSku` e `ProductReview` do projeto.
- Produces: dry-run legível por padrão; com `--apply`, 300 updates transacionais de `gtin` e `rawSpreadsheetData.GTIN`.

- [ ] **Step 1: Implementar validações e dry-run sem mutação**

O script deve carregar `./_prod-env`, exigir projeto/nome corretos, 300 códigos `assigned`, 300 produtos, códigos únicos e associação única. Deve resolver primeiro por `assignedProductReviewId` e usar `assignedProductSku` apenas como fallback. Se qualquer invariável falhar, lançar erro antes da transação.

- [ ] **Step 2: Executar o dry-run contra o banco configurado**

Run: `node --env-file=.env --import tsx scripts/restore-mecanica-forte-gtins.ts`

Expected: `300` restaurações planejadas, `0` conflitos, `0` gravações.

- [ ] **Step 3: Implementar e revisar o caminho `--apply`**

Dentro de `prisma.$transaction`, atualizar somente produtos do projeto com GTIN vazio, mesclando `{ ...sheet, GTIN: code }`. Exigir que a contagem atualizada seja exatamente 300; caso contrário, abortar a transação.

- [ ] **Step 4: Aplicar a restauração uma única vez**

Run: `node --env-file=.env --import tsx scripts/restore-mecanica-forte-gtins.ts --apply`

Expected: transação concluída com `300` produtos atualizados e nenhum registro do pool alterado.

- [ ] **Step 5: Verificar o estado posterior em nova consulta**

Run: `node --env-file=.env --import tsx scripts/restore-mecanica-forte-gtins.ts`

Expected: `300` produtos com GTIN, `300` GTINs únicos, `300` correspondências com os códigos do projeto e `0` restaurações pendentes.

### Task 3: Verificação final

**Files:**
- Verify: `app/api/products/sheet-sync/route.ts`
- Verify: `tests/sheet-sync-route.test.ts`
- Verify: `scripts/restore-mecanica-forte-gtins.ts`

**Interfaces:**
- Consumes: implementação e estado restaurado das Tasks 1 e 2.
- Produces: evidência de ausência de regressão e relatório final ao usuário.

- [ ] **Step 1: Rodar a suíte completa**

Run: `npm test`

Expected: exit `0`, nenhuma falha.

- [ ] **Step 2: Rodar o typecheck**

Run: `npx tsc --noEmit`

Expected: exit `0`, nenhum erro TypeScript.

- [ ] **Step 3: Conferir o diff e o estado do banco**

Run: `git diff --check` e o dry-run do script.

Expected: nenhum erro de whitespace; banco com 300/300 GTINs restaurados e nenhuma pendência.

- [ ] **Step 4: Criar commit focado**

Run:

```bash
git add app/api/products/sheet-sync/route.ts tests/sheet-sync-route.test.ts scripts/restore-mecanica-forte-gtins.ts docs/superpowers/plans/2026-08-26-restauracao-gtin-mecanica-forte.md
git commit -m "fix(planilha): preserva e restaura GTINs existentes"
```

Expected: somente os arquivos relacionados entram no commit.
