# Importação Bling: Foto de Referência e Descrição Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A foto trazida na importação de produtos do Bling passa a virar referência para a IA gerar em cima (em vez de foto final que pula a geração), e a descrição já cadastrada no Bling passa a alimentar a coluna "Principais informações do produto" — incluindo um script de correção pros produtos já importados antes dessa mudança.

**Architecture:** Toda a lógica muda em `lib/bling-import.ts`, reaproveitando os mesmos campos/rotas que a tela de produto já usa para referência de IA (`aiReferenceImages`/`aiReferenceSource`) e para a coluna de informações (`rawSpreadsheetData`). Um script de backfill único e idempotente (`scripts/backfill-bling-reference-photos-and-descriptions.ts`) corrige os produtos já importados, reaproveitando as mesmas funções.

**Tech Stack:** Next.js (lib puro, sem rota nova), Prisma, Vitest, tsx (scripts).

## Global Constraints

- A foto do Bling deve gravar em `aiReferenceImages` (JSON array de 1 URL) + `aiReferenceSource: "own"`, nunca mais em `ownImages`/`useOwnImages`.
- Só grava foto se o produto ainda não tiver nenhuma `aiReferenceImages` — nunca sobrescreve referência já configurada manualmente.
- Continua trazendo só 1 foto (produto pai/simples) — sem mudança de quantidade.
- A descrição do Bling grava na chave `"Principais informações do produto"` dentro do JSON `rawSpreadsheetData`.
- Só grava a descrição se essa chave estiver vazia/ausente — nunca sobrescreve descrição já escrita (manual ou por IA), seja na primeira importação ou numa atualização.
- O nome exato do(s) campo(s) de descrição na resposta real da API do Bling (`GET /produtos/{id}`) **não está confirmado** contra uma conta real — a Task 2 chama a API de verdade com um produto de teste antes de fechar o mapeamento.
- Sem migration: nenhum campo novo no schema Prisma é necessário (todos os campos usados já existem).
- Testes leves: cobertura mínima e focada, sem suíte exaustiva — preferência explícita do usuário confirmada nesta sessão.
- Ver spec completa em `docs/superpowers/specs/2026-07-31-bling-import-foto-referencia-e-descricao-design.md`.

---

### Task 1: Foto do Bling vira referência de IA

**Files:**
- Modify: `lib/bling-import.ts:264-266` (renomear `hasOwnImages` → `hasAiReferenceImages`), `:330-364` (`upsertOne`, guard `shouldPopulateImages`), `:426-450` (`importReviewImage`)
- Test: `tests/bling-import.test.ts:636-750` (4 casos existentes, ajustar)

**Interfaces:**
- Consumes: nenhuma dependência de task anterior (task inicial).
- Produces: `importReviewImage` passa a gravar `{ aiReferenceImages: string, aiReferenceSource: "own" }` em vez de `{ ownImages: string, useOwnImages: true }`. `upsertOne`'s `ImportItemResult.shouldPopulateImages` passa a refletir ausência de `aiReferenceImages` (não mais de `ownImages`) — usado pela Task 2 sem mudança de assinatura.

- [ ] **Step 1: Ajustar os 4 testes existentes que hoje esperam `ownImages`/`useOwnImages`**

Em `tests/bling-import.test.ts`, dentro do bloco de testes de importação de foto (a partir da linha 636), fazer 4 alterações pontuais:

1. Teste `"baixa e re-hospeda so a primeira foto do produto novo, salva em ownImages e liga useOwnImages"` (linha 636) — trocar o título e a asserção final:

```ts
  it("baixa e re-hospeda so a primeira foto do produto novo, salva em aiReferenceImages com source own", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "NEW1", nome: "Novo" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: {
          data: {
            id: 1,
            codigo: "NEW1",
            nome: "Novo",
            preco: 10,
            precoCusto: 5,
            midia: { imagens: { internas: [{ link: "https://bling.s3/foto1.jpg" }, { link: "https://bling.s3/foto2.jpg" }] } }
          }
        }
      });
    findFirst.mockResolvedValue(null);
    create.mockResolvedValue({ id: "new-id" });
    fetchImageBytes.mockResolvedValueOnce({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" });
    uploadImage.mockResolvedValueOnce({ path: "proj1/new-id/bling.jpg", publicUrl: "https://storage/foto1.jpg" });

    const summary = await importBlingProducts("proj1");

    expect(summary.imagesImported).toBe(1);
    expect(fetchImageBytes).toHaveBeenCalledTimes(1);
    expect(fetchImageBytes).toHaveBeenCalledWith("https://bling.s3/foto1.jpg");
    expect(uploadImage).toHaveBeenCalledWith("proj1/new-id/bling.jpg", expect.any(Uint8Array), "image/jpeg");
    expect(update).toHaveBeenCalledWith({
      where: { id: "new-id" },
      data: { aiReferenceImages: JSON.stringify(["https://storage/foto1.jpg"]), aiReferenceSource: "own" }
    });
  });
```

2. Teste `"nao sobrescreve fotos quando o produto atualizado ja tem fotos proprias"` (linha 670) — trocar o título e o mock de `freshProductFindUnique` (troca a chave `ownImages` por `aiReferenceImages`, resto igual):

```ts
  it("nao sobrescreve fotos quando o produto atualizado ja tem referencia de IA propria", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "SKU1", nome: "Existente", midia: { imagens: { internas: [{ link: "https://bling.s3/foto.jpg" }] } } } }
      });
    findFirst.mockResolvedValueOnce({ id: "pr1", sku: "SKU1", blingProductId: "1", rawSpreadsheetData: JSON.stringify({ Outro: "valor" }) });
    freshProductFindUnique.mockResolvedValueOnce({
      id: "pr1",
      cost: 33,
      rawSpreadsheetData: JSON.stringify({ Outro: "valor" }),
      aiReferenceImages: JSON.stringify(["https://ja-tenho.com/foto.jpg"])
    });
    update.mockResolvedValue({});

    const summary = await importBlingProducts("proj1");

    expect(summary.imagesImported).toBe(0);
    expect(fetchImageBytes).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledTimes(1); // so a sincronizacao de campos Bling
  });
```

3. Teste `"preenche fotos do Bling no update quando o produto existente ainda nao tem foto propria"` (linha 694) — trocar o mock e a asserção final:

```ts
  it("preenche fotos do Bling no update quando o produto existente ainda nao tem referencia de IA", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "SKU1", nome: "Existente", midia: { imagens: { internas: [{ link: "https://bling.s3/foto.jpg" }] } } } }
      });
    findFirst.mockResolvedValueOnce({ id: "pr1", sku: "SKU1", blingProductId: "1", rawSpreadsheetData: null });
    freshProductFindUnique.mockResolvedValueOnce({ id: "pr1", cost: 33, rawSpreadsheetData: null, aiReferenceImages: null });
    update.mockResolvedValue({});
    fetchImageBytes.mockResolvedValueOnce({ bytes: new Uint8Array([9]), contentType: "image/png", ext: "png" });
    uploadImage.mockResolvedValueOnce({ path: "proj1/pr1/bling.png", publicUrl: "https://storage/pr1-0.png" });

    const summary = await importBlingProducts("proj1");

    expect(summary.imagesImported).toBe(1);
    expect(update).toHaveBeenCalledTimes(2);
    expect(update).toHaveBeenLastCalledWith({
      where: { id: "pr1" },
      data: { aiReferenceImages: JSON.stringify(["https://storage/pr1-0.png"]), aiReferenceSource: "own" }
    });
  });
```

4. Teste `"produto com variacoes: busca foto so do pai, nunca das variacoes"` (linha 718) — trocar só a asserção final:

```ts
    expect(update).toHaveBeenCalledWith({
      where: { id: "parent-id" },
      data: { aiReferenceImages: JSON.stringify(["https://storage/pai.jpg"]), aiReferenceSource: "own" }
    });
```

Os demais testes do bloco (linhas 752, 784, 804) não fazem nenhuma asserção sobre `ownImages`/`useOwnImages`/`aiReferenceImages` — não precisam de nenhuma mudança.

- [ ] **Step 2: Rodar os testes e confirmar que falham do jeito esperado (código ainda não mudou)**

Run: `npx vitest run tests/bling-import.test.ts`
Expected: os 4 testes ajustados no Step 1 falham (o código de produção ainda grava em `ownImages`/`useOwnImages`); os demais continuam passando.

- [ ] **Step 3: Renomear o guard e trocar o destino da foto em `lib/bling-import.ts`**

Renomear a função (linha 264-266) de:

```ts
function hasOwnImages(raw: string | null | undefined): boolean {
  return fromJsonString<string[]>(raw ?? null, []).some((u) => typeof u === "string" && u.trim());
}
```

para:

```ts
function hasAiReferenceImages(raw: string | null | undefined): boolean {
  return fromJsonString<string[]>(raw ?? null, []).some((u) => typeof u === "string" && u.trim());
}
```

Dentro de `upsertOne`, no `select` da transação (linha ~333-336):

```ts
      const current = await database.productReview.findUnique({
        where: { id: existing.id },
        select: { id: true, cost: true, rawSpreadsheetData: true, ownImages: true }
      });
```

trocar `ownImages: true` por `aiReferenceImages: true`.

Logo abaixo (linha ~340):

```ts
      shouldPopulateImages = !hasOwnImages(current.ownImages);
```

trocar para:

```ts
      shouldPopulateImages = !hasAiReferenceImages(current.aiReferenceImages);
```

Reescrever `importReviewImage` (linhas 426-450) — comentário e corpo:

```ts
// Se o produto ainda nao tem referencia de IA propria, baixa a foto do
// Bling e grava como referencia (mesmo contrato de
// app/api/products/[id]/ai-reference-images) - a IA gera as 4 fotos
// normalmente usando essa como base (por isso so 1 foto, do produto
// pai/simples). Falha aqui vira log, nunca erro de importacao (o produto
// ja foi salvo).
async function importReviewImage(
  projectId: string,
  result: ImportItemResult,
  imageLink: string | undefined,
  productName: string
): Promise<boolean> {
  if (!result.shouldPopulateImages || !imageLink) return false;
  try {
    const publicUrl = await rehostReviewImage(projectId, result.id, imageLink);
    if (!publicUrl) return false;
    await prisma.productReview.update({
      where: { id: result.id },
      data: { aiReferenceImages: toJsonString([publicUrl]), aiReferenceSource: "own" }
    });
    return true;
  } catch (error) {
    console.error(`[bling-import] falha ao importar foto de ${productName}:`, error instanceof Error ? error.message : error);
    return false;
  }
}
```

Também ajustar o comentário do campo `shouldPopulateImages` em `ImportItemResult` (linha 274), de:

```ts
  // false quando o produto ja tem fotos proprias (nunca sobrescreve curadoria).
```

para:

```ts
  // false quando o produto ja tem referencia de IA propria (nunca sobrescreve curadoria).
```

- [ ] **Step 4: Rodar os testes de novo e confirmar que passam**

Run: `npx vitest run tests/bling-import.test.ts`
Expected: PASS (todos os testes do arquivo)

- [ ] **Step 5: Commit**

```bash
git add lib/bling-import.ts tests/bling-import.test.ts
git commit -m "fix(bling): foto importada vira referencia de IA, nao mais minhas fotos"
```

---

### Task 2: Descrição do Bling na coluna "Principais informações do produto"

**Files:**
- Modify: `lib/bling-import.ts` (interface `BlingProductDetail`, `MappedProduct`, `mapBlingProductToReview`, `UpsertInput`, `RawSheetFields`, `upsertOne`, novos helpers exportados)
- Test: `tests/bling-import.test.ts` (5 casos novos)

**Interfaces:**
- Consumes: nada da Task 1 além do arquivo já modificado (mesma base).
- Produces: `export function extractBlingDescription(detail: BlingProductDetail): string | undefined` e `export function mergeBlingDescriptionIntoRawSpreadsheetData(existingRaw: string | null, description: string | undefined): string | null` — ambas usadas pela Task 3 (script de backfill).

- [ ] **Step 1: Escrever os testes que ainda vão falhar (a descrição ainda não é buscada nem gravada)**

No bloco `describe("mapBlingProductToReview", ...)` (a partir da linha 114), adicionar:

```ts
  it("descricao: prefere descricaoComplementar sobre descricaoCurta quando os dois vem preenchidos", () => {
    const mapped = mapBlingProductToReview({
      id: 1,
      codigo: "X",
      nome: "Produto",
      descricaoCurta: "curta",
      descricaoComplementar: "completa"
    });
    expect(mapped.description).toBe("completa");
  });

  it("descricao: sem nenhum campo de descricao mapeia undefined", () => {
    const mapped = mapBlingProductToReview({ id: 1, codigo: "X", nome: "Produto" });
    expect(mapped.description).toBeUndefined();
  });
```

No bloco `describe("importBlingProducts", ...)`, adicionar (perto dos testes de `rawSpreadsheetData` na linha ~498):

```ts
  it("grava a descricao do Bling na coluna Principais informacoes do produto (create)", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "NOVO", nome: "Novo" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "NOVO", nome: "Novo", descricaoComplementar: "Descricao completa do Bling" } }
      });
    findFirst.mockResolvedValueOnce(null);
    create.mockResolvedValue({});

    await importBlingProducts("proj1");

    expect(JSON.parse(create.mock.calls[0][0].data.rawSpreadsheetData)).toMatchObject({
      "Principais informações do produto": "Descricao completa do Bling"
    });
  });

  it("update: preenche a descricao quando a coluna ainda esta vazia", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "SKU1", nome: "Existente", descricaoCurta: "Descricao curta do Bling" } }
      });
    findFirst.mockResolvedValueOnce({ id: "pr1", sku: "SKU1", blingProductId: "1", rawSpreadsheetData: JSON.stringify({ Outro: "valor" }) });
    freshProductFindUnique.mockResolvedValueOnce({
      id: "pr1",
      cost: 33,
      rawSpreadsheetData: JSON.stringify({ Outro: "valor" }),
      aiReferenceImages: null
    });
    update.mockResolvedValue({});

    await importBlingProducts("proj1");

    const parsed = JSON.parse(update.mock.calls[0][0].data.rawSpreadsheetData);
    expect(parsed).toMatchObject({ Outro: "valor", "Principais informações do produto": "Descricao curta do Bling" });
  });

  it("update: nunca sobrescreve descricao ja preenchida na planilha", async () => {
    blingFetch
      .mockResolvedValueOnce({ ok: true, status: 200, body: { data: [{ id: 1, codigo: "SKU1", nome: "Existente" }] } })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        body: { data: { id: 1, codigo: "SKU1", nome: "Existente", descricaoComplementar: "Descricao nova do Bling" } }
      });
    findFirst.mockResolvedValueOnce({
      id: "pr1",
      sku: "SKU1",
      blingProductId: "1",
      rawSpreadsheetData: JSON.stringify({ "Principais informações do produto": "Descricao ja escrita pelo usuario" })
    });
    freshProductFindUnique.mockResolvedValueOnce({
      id: "pr1",
      cost: 33,
      rawSpreadsheetData: JSON.stringify({ "Principais informações do produto": "Descricao ja escrita pelo usuario" }),
      aiReferenceImages: null
    });
    update.mockResolvedValue({});

    await importBlingProducts("proj1");

    const parsed = JSON.parse(update.mock.calls[0][0].data.rawSpreadsheetData);
    expect(parsed).toMatchObject({ "Principais informações do produto": "Descricao ja escrita pelo usuario" });
  });
```

- [ ] **Step 2: Rodar os testes e confirmar que os novos falham**

Run: `npx vitest run tests/bling-import.test.ts`
Expected: os 5 testes novos falham (`mapped.description` não existe / `rawSpreadsheetData` não contém a chave de descrição); os demais continuam passando.

- [ ] **Step 3: Confirmar contra a API real do Bling o nome do campo de descrição**

Antes de implementar, usar uma conexão Bling de teste já configurada no projeto (ver `lib/bling-client.ts`, `getBlingAccessToken`) para chamar `GET /produtos/{id}` de um produto real com descrição cadastrada, e inspecionar a resposta crua (`console.log(JSON.stringify(res.body, null, 2))` num teste manual descartável, ou via `curl` com o token). Confirmar se o campo é `descricaoCurta`, `descricaoComplementar`, `descricao`, ou outro nome. Ajustar os nomes usados no Step 4 abaixo para o(s) campo(s) que a resposta real realmente trouxer — o código abaixo assume `descricaoCurta`/`descricaoComplementar` como hipótese a confirmar, per a spec.

- [ ] **Step 4: Implementar em `lib/bling-import.ts`**

Adicionar os dois campos na interface `BlingProductDetail` (logo após o campo `midia?`, linha ~81):

```ts
  // Confirmar contra uma resposta real do GET /produtos/{id} antes de subir
  // pra producao - o(s) nome(s) exato(s) de campo pode divergir do
  // documentado (ver Step 3 do plano).
  descricaoCurta?: string;
  descricaoComplementar?: string;
```

Adicionar a função pura logo depois de `parentImageLink` (linha ~143):

```ts
// Prefere descricaoComplementar (texto mais completo) sobre descricaoCurta
// quando os dois vierem preenchidos.
export function extractBlingDescription(detail: BlingProductDetail): string | undefined {
  const complementar = detail.descricaoComplementar?.trim();
  if (complementar) return complementar;
  const curta = detail.descricaoCurta?.trim();
  return curta || undefined;
}
```

Adicionar o campo `description?: string;` em `MappedProduct` (logo após `imageLink?: string;`, linha ~127, antes de `variations: MappedVariation[];`). **Não** adicionar em `MappedVariation` — descrição é só do produto pai/simples, igual à foto.

Em `mapBlingProductToReview` (linha ~164-182), adicionar a chave no objeto retornado:

```ts
    imageLink: parentImageLink(detail.midia),
    description: extractBlingDescription(detail),
```

Adicionar `description?: string;` em `RawSheetFields` (linha ~234-242) e em `UpsertInput` (linha ~278-299).

Adicionar as constantes/helpers logo antes de `rawSheetPatch` (linha ~244):

```ts
const DESCRIPTION_KEYS = [
  "Principais informações do produto",
  "Principais informacoes do produto"
] as const;

function hasDescriptionValue(data: Record<string, unknown>): boolean {
  return DESCRIPTION_KEYS.some((key) => typeof data[key] === "string" && (data[key] as string).trim());
}

// So grava se a coluna estiver vazia - nunca sobrescreve descricao ja
// escrita manualmente ou gerada por IA. Exportada para reuso pelo script
// de backfill (scripts/backfill-bling-reference-photos-and-descriptions.ts).
export function mergeBlingDescriptionIntoRawSpreadsheetData(
  existingRaw: string | null,
  description: string | undefined
): string | null {
  if (!description) return existingRaw;
  const data = fromJsonString<Record<string, unknown>>(existingRaw, {});
  if (hasDescriptionValue(data)) return existingRaw;
  data["Principais informações do produto"] = description;
  return toJsonString(data);
}
```

Em `mergeIntoRawSpreadsheetData` (linha ~257-262), adicionar a checagem de descrição:

```ts
function mergeIntoRawSpreadsheetData(existingRaw: string | null, fields: RawSheetFields): string | null {
  const data = fromJsonString<Record<string, unknown>>(existingRaw, {});
  if (fields.costProvided && fields.cost === null) delete data.Custo;
  Object.assign(data, rawSheetPatch(fields));
  if (fields.description && !hasDescriptionValue(data)) {
    data["Principais informações do produto"] = fields.description;
  }
  return Object.keys(data).length ? toJsonString(data) : null;
}
```

Em `upsertOne`, no objeto `sheetFields` (linha ~320-328), adicionar a chave:

```ts
  const sheetFields: RawSheetFields = {
    cost: data.cost,
    costProvided: data.costProvided,
    pesoLiquido: data.pesoLiquido,
    pesoBruto: data.pesoBruto,
    largura: data.largura,
    altura: data.altura,
    profundidade: data.profundidade,
    description: data.description
  };
```

No caminho de criação (linha ~367-377), preencher a descrição no `createPatch` antes de gravar (o objeto começa vazio, então não precisa checar se já tem valor):

```ts
  const createPatch = rawSheetPatch(sheetFields);
  if (sheetFields.description) {
    createPatch["Principais informações do produto"] = sheetFields.description;
  }
  const created = await prisma.productReview.create({
    data: {
      ...shared,
      cost: data.costProvided ? data.cost ?? null : null,
      rowId: `bling-${blingProductId}`,
      status: "pending_review",
      projectId,
      rawSpreadsheetData: Object.keys(createPatch).length ? toJsonString(createPatch) : null
    }
  });
```

- [ ] **Step 5: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/bling-import.test.ts`
Expected: PASS (todos os testes do arquivo, incluindo os 4 da Task 1 e os 5 novos desta task)

- [ ] **Step 6: Checar tipos**

Run: `npx tsc --noEmit`
Expected: sem erros novos.

- [ ] **Step 7: Commit**

```bash
git add lib/bling-import.ts tests/bling-import.test.ts
git commit -m "feat(bling): importa descricao do produto pra coluna de informacoes"
```

---

### Task 3: Script de correção dos produtos já importados

**Files:**
- Create: `scripts/backfill-bling-reference-photos-and-descriptions.ts`

**Interfaces:**
- Consumes: `getBlingProductDetail(blingId: number, projectId: string): Promise<BlingProductDetail | null>`, `extractBlingDescription(detail: BlingProductDetail): string | undefined`, `mergeBlingDescriptionIntoRawSpreadsheetData(existingRaw: string | null, description: string | undefined): string | null` — todas de `lib/bling-import.ts` (Tasks 1-2, já existentes e exportadas).
- Produces: nada consumido por outra task (task final).

- [ ] **Step 1: Escrever o script**

```ts
// scripts/backfill-bling-reference-photos-and-descriptions.ts
//
// Corrige produtos importados do Bling ANTES da mudanca que passou a
// gravar a foto como referencia de IA (em vez de "minhas fotos") e a
// buscar a descricao do produto. Roda UMA vez, idempotente - rodar de novo
// so mexe no que ainda estiver pendente.
//
// Uso (precisa do DATABASE_URL do ambiente certo):
//   npx tsx scripts/backfill-bling-reference-photos-and-descriptions.ts --dry
//   npx tsx scripts/backfill-bling-reference-photos-and-descriptions.ts
import { prisma } from "../lib/prisma";
import { fromJsonString, toJsonString } from "../lib/json";
import {
  getBlingProductDetail,
  extractBlingDescription,
  mergeBlingDescriptionIntoRawSpreadsheetData
} from "../lib/bling-import";

// So a importacao do Bling grava foto nesse caminho (rehostReviewImage,
// lib/bling-import.ts) - upload manual de "minhas fotos" grava em .../own/...,
// nunca .../bling.*. Usado pra nunca mexer em foto que o usuario confirmou
// manualmente depois da importacao.
const BLING_REHOST_PATTERN = /\/bling\.[a-z0-9]+$/i;

function hasDescriptionAlready(rawSpreadsheetData: string | null): boolean {
  const data = fromJsonString<Record<string, unknown>>(rawSpreadsheetData, {});
  return [
    data["Principais informações do produto"],
    data["Principais informacoes do produto"]
  ].some((v) => typeof v === "string" && v.trim());
}

// So retorna a URL quando o estado bate EXATAMENTE com "so o que o Bling
// trouxe, nunca foi tocado depois": useOwnImages ligado, exatamente 1 foto,
// e essa foto veio do rehost do Bling. Qualquer outra coisa (mais de 1 foto,
// ou uma foto que nao veio do Bling) e deixada quieta - risco de desfazer
// curadoria manual do usuario.
function singleBlingPhotoUrl(ownImages: string | null, useOwnImages: boolean): string | null {
  if (!useOwnImages) return null;
  const urls = fromJsonString<string[]>(ownImages, []).filter((u) => typeof u === "string" && u.trim());
  if (urls.length !== 1) return null;
  return BLING_REHOST_PATTERN.test(urls[0]) ? urls[0] : null;
}

function hasAiReferenceImages(aiReferenceImages: string | null): boolean {
  return fromJsonString<string[]>(aiReferenceImages, []).some((u) => typeof u === "string" && u.trim());
}

async function main() {
  const dry = process.argv.includes("--dry");

  const products = await prisma.productReview.findMany({
    where: { blingProductId: { not: null } },
    select: {
      id: true,
      projectId: true,
      blingProductId: true,
      originalName: true,
      ownImages: true,
      useOwnImages: true,
      aiReferenceImages: true,
      rawSpreadsheetData: true
    }
  });

  let photoFixed = 0;
  let photoSkipped = 0;
  let descriptionFixed = 0;
  let descriptionSkipped = 0;
  let descriptionFetchFailed = 0;

  for (const product of products) {
    const photoUrl = singleBlingPhotoUrl(product.ownImages, product.useOwnImages);
    const needsPhotoFix = photoUrl != null && !hasAiReferenceImages(product.aiReferenceImages);
    if (needsPhotoFix) {
      photoFixed += 1;
      console.log(`[foto] ${dry ? "(dry) " : ""}${product.originalName} (${product.id}): move ${photoUrl} pra aiReferenceImages/own`);
      if (!dry) {
        await prisma.productReview.update({
          where: { id: product.id },
          data: {
            aiReferenceImages: toJsonString([photoUrl as string]),
            aiReferenceSource: "own",
            ownImages: null,
            useOwnImages: false
          }
        });
      }
    } else {
      photoSkipped += 1;
    }

    if (hasDescriptionAlready(product.rawSpreadsheetData)) {
      descriptionSkipped += 1;
      continue;
    }
    if (!product.projectId) {
      descriptionSkipped += 1;
      continue;
    }
    const detail = await getBlingProductDetail(Number(product.blingProductId), product.projectId);
    if (!detail) {
      descriptionFetchFailed += 1;
      console.error(`[descricao] falha ao buscar detalhe do produto ${product.originalName} (${product.id}) no Bling - pulando.`);
      continue;
    }
    const description = extractBlingDescription(detail);
    if (!description) {
      descriptionSkipped += 1;
      continue;
    }
    descriptionFixed += 1;
    console.log(`[descricao] ${dry ? "(dry) " : ""}${product.originalName} (${product.id}): preenche a coluna de informacoes`);
    if (!dry) {
      await prisma.productReview.update({
        where: { id: product.id },
        data: {
          rawSpreadsheetData: mergeBlingDescriptionIntoRawSpreadsheetData(product.rawSpreadsheetData, description)
        }
      });
    }
  }

  console.log(
    `\nFoto: ${photoFixed} corrigida(s), ${photoSkipped} pulada(s) (ja ok ou nao bate com o padrao do Bling).`
  );
  console.log(
    `Descricao: ${descriptionFixed} preenchida(s), ${descriptionSkipped} pulada(s) (ja tinham descricao ou o Bling nao trouxe nenhuma), ${descriptionFetchFailed} falha(s) ao buscar no Bling.`
  );
  if (dry) console.log("\n(dry) nada gravado. Rode sem --dry para aplicar.");
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
```

- [ ] **Step 2: Checar tipos**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 3: Rodar em modo `--dry` contra o banco de um ambiente com produtos Bling reais**

Run: `npx tsx scripts/backfill-bling-reference-photos-and-descriptions.ts --dry`
Expected: imprime quantos produtos seriam corrigidos de foto e de descrição, sem gravar nada. Conferir os números fazem sentido (comparar com uma contagem manual de alguns produtos conhecidos, se possível) antes de rodar sem `--dry`.

- [ ] **Step 4: Commit**

```bash
git add scripts/backfill-bling-reference-photos-and-descriptions.ts
git commit -m "feat(bling): script de backfill pra fotos e descricao ja importadas"
```

## Self-Review Notes

- Cobertura da spec: seção 1 (foto → referência de IA) → Task 1; seção 2 (descrição → coluna de informações, regra de nunca sobrescrever) → Task 2; seção 3 (script de correção, com a mesma regra de segurança do padrão de URL `/bling.*` e de nunca sobrescrever descrição) → Task 3.
- Tipos consistentes: `extractBlingDescription`/`mergeBlingDescriptionIntoRawSpreadsheetData` são definidos na Task 2 com a assinatura exata que a Task 3 importa e usa, sem variação de nome.
- Verificação em aberto sinalizada explicitamente (não é um placeholder oculto): o nome real do campo de descrição do Bling precisa ser confirmado contra uma resposta real da API antes de fechar a Task 2 (Step 3 da Task 2) — isso é uma tarefa concreta com uma ação definida (chamar a API, inspecionar o JSON), não uma lacuna vaga.
