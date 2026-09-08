# Resolução Segura de Produto no Olist Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Impedir que a exportação Olist use IDs de variações ou registros históricos excluídos retornados para o mesmo SKU do produto ativo.

**Architecture:** A seleção será separada em uma função pura que classifica a resposta da busca por SKU em `found`, `not_found` ou `blocked`. O upsert usará essa decisão antes de qualquer escrita e poderá validar um `olistProductId` persistido por GET; a rota passará esse ID sem alterar o payload comercial.

**Tech Stack:** TypeScript, Next.js App Router, Prisma, Vitest, API Olist/Tiny v3.

## Global Constraints

- IDs com `tipoVariacao: "V"` nunca podem ser usados em `PUT /produtos/{id}` como produto principal.
- Produto com variações exige candidato `tipoVariacao: "P"`; produto simples exige candidato `tipoVariacao: "N"`.
- Somente registros ativos (`situacao: "A"`) podem ser atualizados; excluídos (`"E"`) nunca são fallback.
- Mais de um candidato ativo compatível bloqueia o produto, sem chamada POST ou PUT.
- Se o SKU existir apenas em variações, excluídos ou tipos incompatíveis, bloquear sem criar.
- Somente ausência real do SKU permite seguir para criação.
- Nenhum teste automatizado pode escrever na conta Olist real.
- Estoque e criação de marcas permanecem fora do escopo.

---

### Task 1: Classificador puro de candidatos Olist

**Files:**
- Create: `tests/olist-product-resolution.test.ts`
- Modify: `lib/olist-products.ts:14-25`

**Interfaces:**
- Consumes: itens retornados por `GET /produtos?codigo={sku}`.
- Produces: `selectOlistProductCandidate(items, sku, expectedType): OlistProductResolution`.

- [ ] **Step 1: Escrever os testes que reproduzem o incidente**

Criar `tests/olist-product-resolution.test.ts` com uma tabela base e casos separados:

```ts
import { describe, expect, it } from "vitest";
import { selectOlistProductCandidate } from "@/lib/olist-products";

const item = (overrides: Record<string, unknown>) => ({
  id: 1,
  sku: "1153",
  tipoVariacao: "N",
  situacao: "A",
  ...overrides
});

describe("selectOlistProductCandidate", () => {
  it("ignora variacao que aparece antes do produto normal", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, tipoVariacao: "V" }), item({ id: 20 })],
      "1153",
      "N"
    );
    expect(result).toEqual({ kind: "found", id: 20 });
  });

  it("seleciona produto ativo e ignora o excluido", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, situacao: "E" }), item({ id: 20, situacao: "A" })],
      "1153",
      "N"
    );
    expect(result).toEqual({ kind: "found", id: 20 });
  });

  it("bloqueia dois produtos normais ativos com o mesmo SKU", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10 }), item({ id: 20 })],
      "1153",
      "N"
    );
    expect(result.kind).toBe("blocked");
    expect(result.message).toContain("SKU duplicado no Olist");
  });

  it("bloqueia dois produtos-pai ativos com o mesmo SKU", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, tipoVariacao: "P" }), item({ id: 20, tipoVariacao: "P" })],
      "1153",
      "P"
    );
    expect(result.kind).toBe("blocked");
  });

  it("produto com variacoes escolhe somente candidato pai", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, tipoVariacao: "N" }), item({ id: 20, tipoVariacao: "P" })],
      "1153",
      "P"
    );
    expect(result).toEqual({ kind: "found", id: 20 });
  });

  it("produto simples escolhe somente candidato normal", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, tipoVariacao: "P" }), item({ id: 20, tipoVariacao: "N" })],
      "1153",
      "N"
    );
    expect(result).toEqual({ kind: "found", id: 20 });
  });

  it("bloqueia quando o SKU existe somente como variacao", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, tipoVariacao: "V" })],
      "1153",
      "N"
    );
    expect(result.kind).toBe("blocked");
    expect(result.message).toContain("somente como variação");
  });

  it("bloqueia quando o SKU existe somente em registro excluido", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, situacao: "E" })],
      "1153",
      "N"
    );
    expect(result.kind).toBe("blocked");
    expect(result.message).toContain("produto principal ativo");
  });

  it("retorna not_found quando a busca nao possui o SKU exato", () => {
    const result = selectOlistProductCandidate(
      [item({ id: 10, sku: "OUTRO" })],
      "1153",
      "N"
    );
    expect(result).toEqual({ kind: "not_found" });
  });
});
```

- [ ] **Step 2: Executar o teste e confirmar RED**

Run: `npx vitest run tests/olist-product-resolution.test.ts`

Expected: FAIL porque `selectOlistProductCandidate` ainda não é exportada.

- [ ] **Step 3: Implementar os tipos e a seleção mínima**

Em `lib/olist-products.ts`, substituir o tipo reduzido da listagem e adicionar:

```ts
export type OlistListItem = {
  id: number;
  sku?: string;
  tipoVariacao?: "N" | "P" | "V" | string;
  situacao?: "A" | "E" | string;
};

export type OlistProductResolution =
  | { kind: "found"; id: number }
  | { kind: "not_found" }
  | { kind: "blocked"; message: string };

export function selectOlistProductCandidate(
  items: OlistListItem[],
  sku: string,
  expectedType: "N" | "P"
): OlistProductResolution {
  const exact = items.filter((item) => String(item.sku ?? "") === sku);
  if (!exact.length) return { kind: "not_found" };

  const compatible = exact.filter(
    (item) => item.tipoVariacao === expectedType && item.situacao === "A"
  );
  if (!compatible.length) {
    const onlyVariations = exact.every((item) => item.tipoVariacao === "V");
    return {
      kind: "blocked",
      message: onlyVariations
        ? `O SKU ${sku} existe no Olist somente como variação e não pode ser atualizado como produto principal.`
        : `O SKU ${sku} existe no Olist, mas não há um produto principal ativo compatível com esta exportação.`
    };
  }

  if (compatible.length > 1) {
    return {
      kind: "blocked",
      message: `SKU duplicado no Olist: existem múltiplos produtos ativos compatíveis para o SKU ${sku}. Corrija o cadastro no Olist e tente novamente.`
    };
  }
  return { kind: "found", id: compatible[0].id };
}
```

- [ ] **Step 4: Executar o teste e confirmar GREEN**

Run: `npx vitest run tests/olist-product-resolution.test.ts`

Expected: 9 testes passando.

- [ ] **Step 5: Commit da unidade pura**

```bash
git add tests/olist-product-resolution.test.ts lib/olist-products.ts
git commit -m "fix(olist): seleciona produto por SKU com seguranca"
```

---

### Task 2: Bloqueio antes de qualquer escrita no upsert

**Files:**
- Modify: `tests/olist-anexos.test.ts:55-105`
- Modify: `lib/olist-products.ts:19-25,125-175`

**Interfaces:**
- Consumes: `selectOlistProductCandidate`, `payload.variacoes` e modo do upsert.
- Produces: `findOlistProductByCode(sku, expectedType, projectId): Promise<OlistProductResolution>` e bloqueio via `UpsertResult`.

- [ ] **Step 1: Escrever testes de integração do upsert**

Adicionar ao bloco `describe("upsertOlistProduct + anexos")`:

```ts
it("na ambiguidade bloqueia sem fazer PUT nem POST", async () => {
  olistFetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    body: {
      itens: [
        { id: 10, sku: "1047", tipoVariacao: "N", situacao: "A" },
        { id: 20, sku: "1047", tipoVariacao: "N", situacao: "A" }
      ]
    }
  });

  const result = await upsertOlistProduct(payload as never, "update", "proj1");

  expect(result.ok).toBe(false);
  expect(result.error).toContain("SKU duplicado no Olist");
  expect(olistFetch).toHaveBeenCalledTimes(1);
  expect(olistFetch).not.toHaveBeenCalledWith(
    expect.any(String),
    expect.objectContaining({ method: expect.stringMatching(/POST|PUT/) }),
    expect.any(String)
  );
});

it("somente variacoes bloqueia sem criar produto duplicado", async () => {
  olistFetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    body: { itens: [{ id: 10, sku: "1047", tipoVariacao: "V", situacao: "A" }] }
  });

  const result = await upsertOlistProduct(payload as never, "update", "proj1");

  expect(result.ok).toBe(false);
  expect(result.error).toContain("somente como variação");
  expect(olistFetch).toHaveBeenCalledTimes(1);
});

it("somente registro excluido bloqueia sem PUT nem POST", async () => {
  olistFetch.mockResolvedValueOnce({
    ok: true,
    status: 200,
    body: { itens: [{ id: 10, sku: "1047", tipoVariacao: "N", situacao: "E" }] }
  });

  const result = await upsertOlistProduct(payload as never, "update", "proj1");

  expect(result.ok).toBe(false);
  expect(result.error).toContain("produto principal ativo");
  expect(olistFetch).toHaveBeenCalledTimes(1);
});

it("ausencia real do SKU segue para CREATE", async () => {
  olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
    if (path === "/produtos" && !opts.method) {
      return { ok: true, status: 200, body: { itens: [] } };
    }
    if (path === "/produtos" && opts.method === "POST") {
      return { ok: true, status: 200, body: { id: 55 } };
    }
    if (path === "/produtos/55/anexos") return { ok: true, status: 200, body: [] };
    throw new Error(`chamada inesperada: ${opts.method} ${path}`);
  });

  const result = await upsertOlistProduct(payload as never, "update", "proj1");
  expect(result).toMatchObject({ ok: true, action: "created", olistId: 55 });
});
```

Atualizar o fixture do teste UPDATE existente para incluir `tipoVariacao: "N"` e `situacao: "A"`.

Aplicar a mesma forma aos fixtures de busca bem-sucedida em `tests/olist-gtin-fallback.test.ts`:

```ts
body: {
  data: [{ id: 77, sku: payload.sku, tipoVariacao: "N", situacao: "A" }]
}
```

- [ ] **Step 2: Executar os testes e confirmar RED**

Run: `npx vitest run tests/olist-anexos.test.ts`

Expected: FAIL porque o upsert ainda converte qualquer ausência de ID em CREATE e não propaga `blocked`.

- [ ] **Step 3: Integrar a resolução ao upsert**

Alterar a busca para receber o tipo esperado e preservar o estado bloqueado:

```ts
export async function findOlistProductByCode(
  sku: string,
  expectedType: "N" | "P",
  projectId: string
): Promise<OlistProductResolution> {
  const res = await olistFetch<{ data?: OlistListItem[]; itens?: OlistListItem[] }>(
    "/produtos",
    { query: { codigo: sku } },
    projectId
  );
  if (!res.ok) {
    return { kind: "blocked", message: `Não foi possível consultar o SKU ${sku} no Olist (${olistError(res.body, res.status)}).` };
  }
  return selectOlistProductCandidate(res.body?.data || res.body?.itens || [], sku, expectedType);
}
```

No `upsertOlistProduct`, derivar `expectedType` com `payload.variacoes?.length ? "P" : "N"`. Quando a resolução for `blocked`, retornar `{ ok: false, action: "updated", error: resolution.message }` antes de qualquer escrita. Quando for `found`, manter o PUT atual. Somente `not_found` segue para POST.

- [ ] **Step 4: Executar os testes da integração Olist**

Run: `npx vitest run tests/olist-anexos.test.ts tests/olist-gtin-fallback.test.ts tests/olist-product-resolution.test.ts`

Expected: todos passando; fixtures de UPDATE devem declarar `tipoVariacao` e `situacao` explicitamente.

- [ ] **Step 5: Commit do bloqueio de escrita**

```bash
git add tests/olist-anexos.test.ts tests/olist-gtin-fallback.test.ts lib/olist-products.ts
git commit -m "fix(olist): bloqueia atualizacao de SKU ambiguo"
```

---

### Task 3: Validar o ID Olist persistido

**Files:**
- Modify: `tests/olist-anexos.test.ts`
- Modify: `tests/olist-api-export-photo-gate.test.ts`
- Modify: `lib/olist-products.ts:125-175`
- Modify: `app/api/export/olist-api/route.ts:84-120`

**Interfaces:**
- Consumes: quarto argumento opcional `persistedOlistId?: number` de `upsertOlistProduct`.
- Produces: validação GET do ID antes do uso e fallback para busca segura por SKU.

- [ ] **Step 1: Escrever teste para ID persistido válido e inválido**

Adicionar em `tests/olist-anexos.test.ts`:

```ts
it("usa ID persistido somente quando o GET confirma SKU e tipo", async () => {
  olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
    if (path === "/produtos/88" && !opts.method) {
      return { ok: true, status: 200, body: { data: { id: 88, sku: "1047", tipoVariacao: "N", situacao: "A" } } };
    }
    if (path === "/produtos/88" && opts.method === "PUT") return { ok: true, status: 204, body: {} };
    if (path === "/produtos/88/anexos") return { ok: true, status: 200, body: [] };
    throw new Error(`chamada inesperada: ${opts.method} ${path}`);
  });

  const result = await upsertOlistProduct(payload as never, "update", "proj1", 88);
  expect(result).toMatchObject({ ok: true, action: "updated", olistId: 88 });
  expect(olistFetch).not.toHaveBeenCalledWith("/produtos", expect.anything(), "proj1");
});

it("ID persistido invalido cai na busca segura e nao recebe PUT", async () => {
  olistFetch.mockImplementation(async (path: string, opts: { method?: string }) => {
    if (path === "/produtos/88" && !opts.method) {
      return { ok: true, status: 200, body: { data: { id: 88, sku: "1047", tipoVariacao: "V", situacao: "A" } } };
    }
    if (path === "/produtos" && !opts.method) {
      return { ok: true, status: 200, body: { itens: [{ id: 99, sku: "1047", tipoVariacao: "N", situacao: "A" }] } };
    }
    if (path === "/produtos/99" && opts.method === "PUT") return { ok: true, status: 204, body: {} };
    if (path === "/produtos/99/anexos") return { ok: true, status: 200, body: [] };
    throw new Error(`chamada inesperada: ${opts.method} ${path}`);
  });

  const result = await upsertOlistProduct(payload as never, "update", "proj1", 88);
  expect(result).toMatchObject({ ok: true, action: "updated", olistId: 99 });
  expect(olistFetch).not.toHaveBeenCalledWith(
    "/produtos/88",
    expect.objectContaining({ method: "PUT" }),
    "proj1"
  );
});
```

Na rota, adicionar uma asserção de que `upsertOlistProduct` recebe o quarto argumento quando `parent.olistProductId` é numérico:

```ts
it("encaminha o olistProductId persistido para validacao no upsert", async () => {
  productFindFirst.mockResolvedValue({
    id: "p1",
    sku: "SKU1",
    originalName: "Produto X",
    stock: 1,
    olistProductId: "88",
    category: null,
    images: [],
    ownImages: JSON.stringify(["https://cdn/own1.jpg"])
  });
  const { upsertOlistProduct } = await import("@/lib/olist-products");
  vi.mocked(upsertOlistProduct).mockResolvedValue({
    ok: true,
    olistId: 88,
    action: "updated"
  } as never);

  await POST(postBody({ productId: "p1" }));

  expect(upsertOlistProduct).toHaveBeenCalledWith(
    expect.objectContaining({ sku: "SKU1" }),
    "update",
    "proj1",
    88
  );
});
```

- [ ] **Step 2: Executar os testes e confirmar RED**

Run: `npx vitest run tests/olist-anexos.test.ts tests/olist-api-export-photo-gate.test.ts`

Expected: FAIL porque o quarto argumento ainda não existe e a rota não o encaminha.

- [ ] **Step 3: Implementar validação somente leitura do ID**

Adicionar helper interno:

```ts
async function validatePersistedOlistId(
  id: number,
  sku: string,
  expectedType: "N" | "P",
  projectId: string
): Promise<boolean> {
  const res = await olistFetch<{ data?: OlistListItem; id?: number; sku?: string; tipoVariacao?: string; situacao?: string }>(
    `/produtos/${id}`,
    {},
    projectId
  );
  if (!res.ok) return false;
  const item = res.body?.data ?? res.body;
  return (
    Number(item?.id) === id &&
    String(item?.sku ?? "") === sku &&
    item?.tipoVariacao === expectedType &&
    item?.situacao === "A"
  );
}
```

Estender a assinatura sem quebrar chamadas existentes:

```ts
export async function upsertOlistProduct(
  payload: OlistProductPayload,
  mode: "update" | "skip" | "create",
  projectId: string,
  persistedOlistId?: number
): Promise<UpsertResult>
```

Se o modo permitir atualização e o ID persistido for finito, validar por GET. Usá-lo apenas quando o helper retornar `true`; caso contrário, executar `findOlistProductByCode`.

Em `app/api/export/olist-api/route.ts`, calcular:

```ts
const persistedOlistId = Number(parent.olistProductId);
const result = await upsertOlistProduct(
  payload,
  mode,
  project.id,
  Number.isFinite(persistedOlistId) && persistedOlistId > 0 ? persistedOlistId : undefined
);
```

- [ ] **Step 4: Executar os testes alterados e confirmar GREEN**

Run: `npx vitest run tests/olist-anexos.test.ts tests/olist-api-export-photo-gate.test.ts tests/olist-gtin-fallback.test.ts tests/olist-product-resolution.test.ts`

Expected: todos passando.

- [ ] **Step 5: Commit da validação do ID persistido**

```bash
git add tests/olist-anexos.test.ts tests/olist-api-export-photo-gate.test.ts lib/olist-products.ts app/api/export/olist-api/route.ts
git commit -m "fix(olist): valida ID persistido antes do update"
```

---

### Task 4: Verificação local e diagnóstico somente leitura

**Files:**
- Modify: `HANDOFF.md`

**Interfaces:**
- Consumes: implementação concluída e banco configurado.
- Produces: evidência de testes, typecheck e decisões de resolução da New Store sem escrita externa.

- [ ] **Step 1: Executar todos os testes Olist**

Run: `npx vitest run tests/olist-*.test.ts`

Expected: todos os arquivos e testes Olist passando, sem falhas.

- [ ] **Step 2: Executar a suíte completa**

Run: `npm test`

Expected: exit code 0 e nenhuma falha.

- [ ] **Step 3: Executar o typecheck**

Run: `npx tsc --noEmit`

Expected: exit code 0.

- [ ] **Step 4: Fazer diagnóstico read-only da New Store**

Executar uma consulta temporária que reutilize `selectOlistProductCandidate` para os SKUs do lote e imprima somente:

```text
SKU | tipos encontrados | situações encontradas | decisão | ID escolhido
```

A consulta pode chamar apenas GET no Olist. Não chamar `upsertOlistProduct`, `PUT` ou `POST`. Confirmar especialmente que `1153` resolve para `345455553` e `2846` resolve para `345455745`, os únicos produtos principais ativos observados, em vez dos IDs de variação excluídos.

- [ ] **Step 5: Registrar evidências no HANDOFF**

Adicionar uma entrada datada de `2026-09-08` contendo causa raiz, arquivos alterados, contagem exata da suíte, resultado do typecheck e confirmação de que nenhuma escrita real foi feita no Olist.

- [ ] **Step 6: Commit da documentação técnica**

```bash
git add HANDOFF.md
git commit -m "docs: registra correcao de historicos Olist"
```

Após esse commit, parar antes do teste canário real. A atualização de um produto da New Store exige autorização explícita do usuário.
