# Padrão de título entre produtos parecidos - Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer a geração de título SEO olhar produtos parecidos já gerados no mesmo projeto e seguir o mesmo padrão de estrutura/ordem de palavras, em vez de reinventar o título a cada chamada de IA isolada.

**Architecture:** Novo módulo puro `lib/title-pattern-reference.ts` com (1) uma função de similaridade lexical (tokeniza + Jaccard) que escolhe até 2 exemplos de título entre candidatos, e (2) uma função de I/O que busca esses candidatos no banco (mesmo projeto, produtos não-variação, com título já gerado/aprovado). `lib/ai-copy.ts` ganha um novo campo opcional em `opts` para renderizar esses exemplos como bloco de referência no prompt. As duas rotas de geração (`generate-all`, `generate-ai`) passam a chamar a busca antes de montar o prompt.

**Tech Stack:** Next.js API routes, Prisma, TypeScript, Vitest.

## Global Constraints

- Sem chamada de IA extra para detectar similaridade — só comparação lexical local (spec: "Abordagens consideradas", opção 1 escolhida).
- Sem migration/mudança de schema.
- Só o TÍTULO segue o padrão; a descrição geral e a estrutura fixa (Ficha Técnica etc.) não mudam.
- Candidatos a exemplo: produtos do MESMO projeto, `relationType !== "variation"`, com a geração mais recente em status `ai_generated` ou `ai_approved` (nunca `ai_rejected`) e `titleSeo` não vazio.
- Limiar de similaridade: no mínimo 2 tokens significativos em comum E Jaccard ≥ 0.5. Sem isso, nenhum exemplo é usado (comportamento atual preservado).
- No máximo 2 exemplos, ordenados por similaridade desc; empate mantém a ordem de entrada (a query já busca por `createdAt desc`, então empate favorece o mais recente).
- Query limitada aos 50 produtos mais recentes do projeto (custo previsível em projetos grandes).
- Instrução do operador continua com prioridade — os exemplos são só referência de estilo.
- Vale nas duas rotas de geração: `app/api/products/generate-all/route.ts` (lote) e `app/api/n8n/products/[id]/generate-ai/route.ts` (individual/regeneração).
- Testes: só a função pura de similaridade e a extensão de `buildProductCopyPrompt` (ambas sem I/O real). Sem teste de integração nas rotas (não têm cobertura hoje).

---

### Task 1: Função pura de similaridade lexical

**Files:**
- Create: `lib/title-pattern-reference.ts`
- Test: `tests/title-pattern-reference.test.ts`

**Interfaces:**
- Consumes: `normalizeName(value: unknown): string | null` de `lib/utils.ts` (já existe — lowercase + remove acentuação).
- Produces:
  - `export type TitlePatternCandidate = { originalName: string; titleSeo: string }`
  - `export function pickTitlePatternExamples(targetName: string, candidates: TitlePatternCandidate[], max = 2): TitlePatternCandidate[]`

- [ ] **Step 1: Escrever os testes (falhando)**

Criar `tests/title-pattern-reference.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { pickTitlePatternExamples } from "@/lib/title-pattern-reference";

describe("pickTitlePatternExamples", () => {
  it("acha match forte (varias palavras em comum, so a medida difere)", () => {
    const candidato = {
      originalName: "União Regular Flare 3/4 SAE Latão Refrigeração R410A R22",
      titleSeo: "União Flare 3/4 SAE Latão para Refrigeração R410A/R22"
    };
    const result = pickTitlePatternExamples(
      "União Regular Flare 7/8 SAE Latão Refrigeração R410A R22",
      [candidato]
    );
    expect(result).toEqual([candidato]);
  });

  it("descarta match fraco (so 1 palavra generica em comum)", () => {
    const result = pickTitlePatternExamples("Torneira Gourmet Cozinha Flexível Preta", [
      { originalName: "Copo Plástico Branco 180ml", titleSeo: "Copo Descartável Branco 180ml Gpack" }
    ]);
    expect(result).toEqual([]);
  });

  it("sem candidatos devolve lista vazia", () => {
    expect(pickTitlePatternExamples("Qualquer Produto", [])).toEqual([]);
  });

  it("nome alvo sem palavras significativas (so numeros/stopwords) devolve lista vazia", () => {
    const result = pickTitlePatternExamples("de 1/2", [
      { originalName: "Produto Qualquer XPTO", titleSeo: "Titulo XPTO" }
    ]);
    expect(result).toEqual([]);
  });

  it("filtra os abaixo do limiar e corta em 2, mantendo os mais similares primeiro", () => {
    const target = "Torneira Gourmet Cozinha Flexível Cromada";
    // score 0.8 (subconjunto exato de 4 dos 5 tokens do alvo)
    const cand1 = { originalName: "Torneira Gourmet Cozinha Flexível", titleSeo: "Torneira Gourmet Flexível para Cozinha" };
    // score 0.667 (4 tokens em comum + 1 token novo)
    const cand4 = { originalName: "Torneira Gourmet Cozinha Flexível Rosa", titleSeo: "Torneira Gourmet Flexível Rosa para Cozinha" };
    // score 0.5 exato (3 tokens em comum + 1 token novo, no limiar)
    const cand2 = { originalName: "Torneira Gourmet Cozinha Standard", titleSeo: "Torneira Gourmet Standard para Cozinha" };
    // score 0.2857 (2 tokens em comum, abaixo do limiar - descartado)
    const cand3 = { originalName: "Torneira Gourmet Bancada Standard", titleSeo: "Torneira Gourmet Bancada Standard" };

    const result = pickTitlePatternExamples(target, [cand3, cand2, cand4, cand1], 2);

    expect(result).toEqual([cand1, cand4]);
  });

  it("empate de score preserva a ordem de entrada (mais recente primeiro, por convencao do chamador)", () => {
    const target = "Torneira Gourmet Cozinha Flexível Cromada";
    const candRosa = { originalName: "Torneira Gourmet Cozinha Flexível Rosa", titleSeo: "Torneira Gourmet Flexível Rosa" };
    const candVerde = { originalName: "Torneira Gourmet Cozinha Flexível Verde", titleSeo: "Torneira Gourmet Flexível Verde" };

    const result = pickTitlePatternExamples(target, [candVerde, candRosa], 2);

    expect(result).toEqual([candVerde, candRosa]);
  });
});
```

- [ ] **Step 2: Rodar os testes e confirmar que falham**

Run: `npx vitest run tests/title-pattern-reference.test.ts`
Expected: FAIL — `Cannot find module '@/lib/title-pattern-reference'` (o arquivo ainda não existe).

- [ ] **Step 3: Implementar `lib/title-pattern-reference.ts`**

```ts
import { normalizeName } from "@/lib/utils";

export type TitlePatternCandidate = { originalName: string; titleSeo: string };

const STOPWORDS = new Set([
  "de", "da", "do", "das", "dos", "com", "para", "e", "em",
  "a", "o", "as", "os", "um", "uma"
]);

function tokenize(value: string): string[] {
  const normalized = normalizeName(value) ?? "";
  return normalized
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length >= 3 && !STOPWORDS.has(token));
}

// Similaridade Jaccard (intersecao/uniao) sobre os tokens significativos dos
// dois nomes. Medidas/numeros curtos (ex.: "7/8", "3/4") viram tokens de 1
// caractere e sao descartados pelo min-length - e exatamente o que deve
// DIFERIR entre produtos parecidos, entao isso e intencional.
function similarity(a: string[], b: string[]): { score: number; shared: number } {
  const setA = new Set(a);
  const setB = new Set(b);
  const shared = [...setA].filter((token) => setB.has(token));
  const union = new Set([...setA, ...setB]).size;
  return { score: union ? shared.length / union : 0, shared: shared.length };
}

// Compara o nome do produto alvo com uma lista de candidatos (produtos ja
// gerados no mesmo projeto) e devolve os `max` mais parecidos, para servirem
// de referencia de PADRAO DE TITULO na geracao de copy (ver lib/ai-copy.ts).
// Exige pelo menos 2 palavras significativas em comum E Jaccard >= 0.5 -
// um match fraco (1 palavra generica coincidente) nao conta.
export function pickTitlePatternExamples(
  targetName: string,
  candidates: TitlePatternCandidate[],
  max = 2
): TitlePatternCandidate[] {
  const targetTokens = tokenize(targetName);
  if (!targetTokens.length) return [];
  return candidates
    .map((candidate) => ({ candidate, ...similarity(targetTokens, tokenize(candidate.originalName)) }))
    .filter((entry) => entry.shared >= 2 && entry.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, max)
    .map((entry) => entry.candidate);
}
```

- [ ] **Step 4: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/title-pattern-reference.test.ts`
Expected: PASS (6 testes).

- [ ] **Step 5: `tsc` e commit**

Run: `npx tsc --noEmit` — deve ficar limpo.

```bash
git add lib/title-pattern-reference.ts tests/title-pattern-reference.test.ts
git commit -m "feat(ai-copy): funcao de similaridade lexical para padrao de titulo"
```

---

### Task 2: Busca dos candidatos no banco (I/O)

**Files:**
- Modify: `lib/title-pattern-reference.ts`
- Test: `tests/title-pattern-reference.test.ts`

**Interfaces:**
- Consumes: `pickTitlePatternExamples` (Task 1, mesmo arquivo); `prisma` de `@/lib/prisma`.
- Produces: `export async function findTitlePatternExamples(projectId: string | null | undefined, targetName: string, excludeProductReviewId: string): Promise<TitlePatternCandidate[]>`

- [ ] **Step 1: Escrever o teste (falhando)**

Adicionar ao final de `tests/title-pattern-reference.test.ts` (mock de Prisma no mesmo padrão de `tests/bling-import.test.ts`):

```ts
const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { productReview: { findMany } } }));

// Import feito DEPOIS do vi.mock acima (hoisted garante a ordem certa mesmo
// com o import no topo do arquivo, mas o findTitlePatternExamples so pode
// ser importado apos declarar o mock - ver mesmo padrao em bling-import.test.ts).
const { findTitlePatternExamples } = await import("@/lib/title-pattern-reference");

describe("findTitlePatternExamples", () => {
  beforeEach(() => {
    findMany.mockReset();
  });

  it("sem projectId devolve lista vazia sem consultar o banco", async () => {
    const result = await findTitlePatternExamples(null, "Qualquer Produto", "self-id");
    expect(result).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("busca produtos do projeto excluindo variacoes e o proprio produto, filtra por titulo utilizavel", async () => {
    findMany.mockResolvedValue([
      { originalName: "União Regular Flare 3/4 SAE Latão", aiGenerations: [{ status: "ai_approved", titleSeo: "União Flare 3/4 SAE Latão" }] },
      { originalName: "União Regular Flare 5/8 SAE Latão", aiGenerations: [{ status: "ai_rejected", titleSeo: "Titulo Rejeitado" }] },
      { originalName: "União Regular Flare 1/4 SAE Latão", aiGenerations: [{ status: "ai_generated", titleSeo: "" }] },
      { originalName: "União Regular Flare 3/8 SAE Latão", aiGenerations: [] }
    ]);

    const result = await findTitlePatternExamples("proj1", "União Regular Flare 7/8 SAE Latão", "self-id");

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ projectId: "proj1", id: { not: "self-id" }, relationType: { not: "variation" } }),
        take: 50
      })
    );
    // So o primeiro (aprovado, com titulo) qualifica como candidato utilizavel;
    // os outros 3 sao filtrados (rejeitado / titulo vazio / sem geracao) antes
    // mesmo de entrar na comparacao de similaridade.
    expect(result).toEqual([{ originalName: "União Regular Flare 3/4 SAE Latão", titleSeo: "União Flare 3/4 SAE Latão" }]);
  });
});
```

- [ ] **Step 2: Rodar os testes e confirmar que falham**

Run: `npx vitest run tests/title-pattern-reference.test.ts`
Expected: FAIL — `findTitlePatternExamples` não exportado ainda.

- [ ] **Step 3: Implementar `findTitlePatternExamples`**

Adicionar `import { prisma } from "@/lib/prisma";` no TOPO de `lib/title-pattern-reference.ts`, junto do `import { normalizeName } from "@/lib/utils";` já existente (não inline no meio do arquivo). Depois, adicionar ao FINAL do arquivo:

```ts
const USABLE_STATUSES = new Set(["ai_generated", "ai_approved"]);

// Busca ate 50 produtos mais recentes do MESMO projeto (exclui o proprio
// produto e variacoes - titulo de variacao cita cor/medida dela, nao e um
// bom "padrao de familia" pra outro produto, ver spec) cuja geracao mais
// recente tem titulo utilizavel (gerado ou aprovado, NUNCA rejeitado - nao
// propaga um padrao ja identificado como ruim). Aplica a similaridade
// lexical (pickTitlePatternExamples) sobre esse conjunto.
export async function findTitlePatternExamples(
  projectId: string | null | undefined,
  targetName: string,
  excludeProductReviewId: string
): Promise<TitlePatternCandidate[]> {
  if (!projectId) return [];
  const rows = await prisma.productReview.findMany({
    where: {
      projectId,
      id: { not: excludeProductReviewId },
      relationType: { not: "variation" }
    },
    select: {
      originalName: true,
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1, select: { status: true, titleSeo: true } }
    },
    orderBy: { createdAt: "desc" },
    take: 50
  });

  const usable: TitlePatternCandidate[] = [];
  for (const row of rows) {
    const generation = row.aiGenerations[0];
    if (!generation || !USABLE_STATUSES.has(generation.status)) continue;
    if (!generation.titleSeo || !generation.titleSeo.trim()) continue;
    usable.push({ originalName: row.originalName, titleSeo: generation.titleSeo });
  }
  return pickTitlePatternExamples(targetName, usable);
}
```

- [ ] **Step 4: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/title-pattern-reference.test.ts`
Expected: PASS (8 testes no total).

- [ ] **Step 5: `tsc` e commit**

Run: `npx tsc --noEmit` — deve ficar limpo.

```bash
git add lib/title-pattern-reference.ts tests/title-pattern-reference.test.ts
git commit -m "feat(ai-copy): busca de candidatos a padrao de titulo no mesmo projeto"
```

---

### Task 3: Bloco de exemplos no prompt (`buildProductCopyPrompt`)

**Files:**
- Modify: `lib/ai-copy.ts:38-51` (assinatura), `lib/ai-copy.ts:73-79` (após `hasVariations`), `lib/ai-copy.ts:199-203` (final do template)
- Test: `tests/ai-copy-title-pattern.test.ts` (novo arquivo)

**Interfaces:**
- Consumes: `TitlePatternCandidate` de `@/lib/title-pattern-reference` (Task 1).
- Produces: `buildProductCopyPrompt` ganha `opts.titlePatternExamples?: TitlePatternCandidate[]` (compatível com chamadas antigas, é opcional).

- [ ] **Step 1: Escrever o teste (falhando)**

Criar `tests/ai-copy-title-pattern.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { buildProductCopyPrompt } from "@/lib/ai-copy";

function minimalProduct(overrides: Record<string, unknown> = {}) {
  return {
    id: "p1",
    originalName: "Produto Teste",
    rawSpreadsheetData: null,
    decisions: [],
    candidates: [],
    ...overrides
  } as any;
}

describe("buildProductCopyPrompt - padrao de titulo de produtos parecidos", () => {
  it("inclui o bloco de padrao quando ha exemplos", () => {
    const prompt = buildProductCopyPrompt(minimalProduct(), undefined, undefined, [], null, {
      titlePatternExamples: [
        { originalName: "União Regular Flare 3/4 SAE Latão", titleSeo: "União Flare 3/4 SAE Latão para Refrigeração" }
      ]
    });
    expect(prompt).toContain("Padrao de titulo usado em produtos PARECIDOS");
    expect(prompt).toContain("União Regular Flare 3/4 SAE Latão");
    expect(prompt).toContain("União Flare 3/4 SAE Latão para Refrigeração");
  });

  it("omite o bloco quando opts.titlePatternExamples esta vazio", () => {
    const prompt = buildProductCopyPrompt(minimalProduct(), undefined, undefined, [], null, { titlePatternExamples: [] });
    expect(prompt).not.toContain("Padrao de titulo usado em produtos PARECIDOS");
  });

  it("omite o bloco quando opts nao e informado (chamada antiga, compatibilidade)", () => {
    const prompt = buildProductCopyPrompt(minimalProduct());
    expect(prompt).not.toContain("Padrao de titulo usado em produtos PARECIDOS");
  });
});
```

- [ ] **Step 2: Rodar os testes e confirmar que falham**

Run: `npx vitest run tests/ai-copy-title-pattern.test.ts`
Expected: FAIL — o texto "Padrao de titulo usado em produtos PARECIDOS" nunca aparece (bloco ainda não existe).

- [ ] **Step 3: Implementar em `lib/ai-copy.ts`**

Editar a assinatura de `buildProductCopyPrompt` (bloco `opts`):

```ts
  // visualObservation = descricao objetiva da FOTO real (passo 1 de visao, ver
  // observeProductPhotos): a IA escreve usando isso como verdade fisica do
  // produto, sem precisar reanalisar a imagem (que ela sub-presta atencao no
  // prompt grande). hasPhotos = modo antigo (imagem anexada direto), fallback.
  // titlePatternExamples = titulos de produtos PARECIDOS ja gerados neste
  // projeto (ver lib/title-pattern-reference.ts) - so influencia o TITULO.
  opts: {
    hasPhotos?: boolean;
    visualObservation?: string | null;
    titlePatternExamples?: { originalName: string; titleSeo: string }[];
  } = {}
) {
```

Logo após a linha `const hasVariations = variationLabels.length > 0;`, adicionar:

```ts
  // So entra no prompt quando ha exemplo (ver findTitlePatternExamples) - sem
  // isso, prompt igual ao de hoje. So afeta o TITULO, nunca a descricao.
  const titlePatternBlock = opts.titlePatternExamples?.length
    ? `\nPadrao de titulo usado em produtos PARECIDOS deste mesmo projeto - siga a MESMA estrutura/ordem de palavras para o titulo deste produto, adaptando para os dados especificos DELE (nao copie medidas/cores/specs que sejam de outro produto):\n${opts.titlePatternExamples.map((example) => `- "${example.originalName}" -> "${example.titleSeo}"`).join("\n")}\n`
    : "";
```

No final do template literal, trocar:

```
Texto atual para ajuste:
${currentCopy?.titleSeo || currentCopy?.descriptionHtml ? JSON.stringify(currentCopy, null, 2) : "Nao ha texto atual informado."}

Instrucao do operador para esta geracao:
${instruction || "Sem instrucao adicional."}`;
```

por:

```
Texto atual para ajuste:
${currentCopy?.titleSeo || currentCopy?.descriptionHtml ? JSON.stringify(currentCopy, null, 2) : "Nao ha texto atual informado."}
${titlePatternBlock}
Instrucao do operador para esta geracao:
${instruction || "Sem instrucao adicional."}`;
```

- [ ] **Step 4: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/ai-copy-title-pattern.test.ts tests/ai-copy-sanitize.test.ts`
Expected: PASS (o novo arquivo + a suíte antiga de `ai-copy.ts`, garantindo que nada quebrou).

- [ ] **Step 5: `tsc` e commit**

Run: `npx tsc --noEmit` — deve ficar limpo.

```bash
git add lib/ai-copy.ts tests/ai-copy-title-pattern.test.ts
git commit -m "feat(ai-copy): bloco de padrao de titulo no prompt de geracao de copy"
```

---

### Task 4: Integrar na geração em lote (`generate-all`)

**Files:**
- Modify: `app/api/products/generate-all/route.ts`

**Interfaces:**
- Consumes: `findTitlePatternExamples` (Task 2), novo campo `opts.titlePatternExamples` de `buildProductCopyPrompt` (Task 3).
- Produces: nenhuma interface nova (endpoint HTTP existente, resposta JSON inalterada).

- [ ] **Step 1: Adicionar o import**

No topo de `app/api/products/generate-all/route.ts`:

```ts
import { findTitlePatternExamples } from "@/lib/title-pattern-reference";
```

- [ ] **Step 2: Usar no loop principal (produtos normais)**

Trocar:

```ts
    const photoUrls = resolveCopyPhotoUrls(product);
    const visualObservation = photoUrls.length ? await observeProductPhotos(product.originalName, photoUrls) : "";
    const fallbackPhotos = photoUrls.length && !visualObservation ? photoUrls : [];
    const prompt = buildProductCopyPrompt(
      product,
      "Gerar titulo SEO e descricao HTML para exportacao Bling apos revisao humana em lote.",
      undefined,
      variations.map((variation) => ({ sku: variation.sku, name: variation.originalName })),
      null,
      { visualObservation, hasPhotos: fallbackPhotos.length > 0 }
    );
```

por:

```ts
    const photoUrls = resolveCopyPhotoUrls(product);
    const visualObservation = photoUrls.length ? await observeProductPhotos(product.originalName, photoUrls) : "";
    const fallbackPhotos = photoUrls.length && !visualObservation ? photoUrls : [];
    const titlePatternExamples = await findTitlePatternExamples(project.id, product.originalName, product.id);
    const prompt = buildProductCopyPrompt(
      product,
      "Gerar titulo SEO e descricao HTML para exportacao Bling apos revisao humana em lote.",
      undefined,
      variations.map((variation) => ({ sku: variation.sku, name: variation.originalName })),
      null,
      { visualObservation, hasPhotos: fallbackPhotos.length > 0, titlePatternExamples }
    );
```

- [ ] **Step 3: Usar no loop de variacoes que geram copy propria**

Trocar:

```ts
      const variationObservation = variationPhotoUrls.length ? await observeProductPhotos(variation.originalName, variationPhotoUrls) : "";
      const variationFallbackPhotos = variationPhotoUrls.length && !variationObservation ? variationPhotoUrls : [];
      const prompt = buildProductCopyPrompt(
        variation,
        "Gerar titulo SEO e descricao HTML da VARIACAO, herdando a fonte do produto pai.",
        undefined,
        [],
        parent,
        { visualObservation: variationObservation, hasPhotos: variationFallbackPhotos.length > 0 }
      );
```

por:

```ts
      const variationObservation = variationPhotoUrls.length ? await observeProductPhotos(variation.originalName, variationPhotoUrls) : "";
      const variationFallbackPhotos = variationPhotoUrls.length && !variationObservation ? variationPhotoUrls : [];
      const variationTitlePatternExamples = await findTitlePatternExamples(project.id, variation.originalName, variation.id);
      const prompt = buildProductCopyPrompt(
        variation,
        "Gerar titulo SEO e descricao HTML da VARIACAO, herdando a fonte do produto pai.",
        undefined,
        [],
        parent,
        { visualObservation: variationObservation, hasPhotos: variationFallbackPhotos.length > 0, titlePatternExamples: variationTitlePatternExamples }
      );
```

- [ ] **Step 4: Verificar compilacao**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 5: Rodar a suíte completa de testes (regressão)**

Run: `npx vitest run`
Expected: PASS em todos os arquivos (nenhuma rota tem teste dedicado hoje para `generate-all`, então isso é só para garantir que nada mais quebrou).

- [ ] **Step 6: Commit**

```bash
git add app/api/products/generate-all/route.ts
git commit -m "feat(ai-copy): usa padrao de titulo de produtos parecidos na geracao em lote"
```

---

### Task 5: Integrar na geração individual (`generate-ai`)

**Files:**
- Modify: `app/api/n8n/products/[id]/generate-ai/route.ts`

**Interfaces:**
- Consumes: `findTitlePatternExamples` (Task 2), novo campo `opts.titlePatternExamples` de `buildProductCopyPrompt` (Task 3).
- Produces: nenhuma interface nova.

- [ ] **Step 1: Adicionar o import**

No topo de `app/api/n8n/products/[id]/generate-ai/route.ts`:

```ts
import { findTitlePatternExamples } from "@/lib/title-pattern-reference";
```

- [ ] **Step 2: Buscar os exemplos e passar pro prompt**

Trocar:

```ts
  const prompt = buildProductCopyPrompt(
    product,
    instruction,
    {
      titleSeo: payload.currentTitleSeo,
      descriptionHtml: payload.currentDescriptionHtml
    },
    variations.map((variation) => ({ sku: variation.sku, name: variation.originalName })),
    inheritFrom,
    { visualObservation, hasPhotos: fallbackPhotos.length > 0 }
  );
```

por:

```ts
  const titlePatternExamples = await findTitlePatternExamples(product.projectId, product.originalName, product.id);

  const prompt = buildProductCopyPrompt(
    product,
    instruction,
    {
      titleSeo: payload.currentTitleSeo,
      descriptionHtml: payload.currentDescriptionHtml
    },
    variations.map((variation) => ({ sku: variation.sku, name: variation.originalName })),
    inheritFrom,
    { visualObservation, hasPhotos: fallbackPhotos.length > 0, titlePatternExamples }
  );
```

Nota: usa sempre `product.originalName`/`product.id` (o produto sendo gerado, não `inheritFrom`) — o padrão de família é independente da herança de fonte de variação (ver spec, seção "Integração nos chamadores").

- [ ] **Step 3: Verificar compilacao**

Run: `npx tsc --noEmit`
Expected: limpo, sem erros.

- [ ] **Step 4: Rodar a suíte completa de testes (regressão)**

Run: `npx vitest run`
Expected: PASS em todos os arquivos.

- [ ] **Step 5: Commit**

```bash
git add "app/api/n8n/products/[id]/generate-ai/route.ts"
git commit -m "feat(ai-copy): usa padrao de titulo de produtos parecidos na geracao individual"
```

---

### Task 6: Verificação final e handoff

**Files:**
- Modify: `HANDOFF.md` (registro da sessão, convenção já usada em todo o projeto)

**Interfaces:**
- Consumes: nenhuma (task de fechamento).
- Produces: nenhuma.

- [ ] **Step 1: Rodar a suíte completa e o `tsc` uma última vez**

Run: `npx tsc --noEmit && npx vitest run`
Expected: tudo limpo/verde.

- [ ] **Step 2: Registrar a sessão em `HANDOFF.md`**

Adicionar uma seção nova no topo do arquivo (mesmo padrão das sessões anteriores), citando: o problema (título variando entre produtos parecidos, ex. MegaAr), a solução (comparação lexical, sem IA extra, sem schema novo), os arquivos tocados (`lib/title-pattern-reference.ts` novo, `lib/ai-copy.ts`, as duas rotas de geração), e a ressalva de que só vale para gerações NOVAS (não reprocessa títulos já gerados antes desta mudança).

- [ ] **Step 3: Commit final**

```bash
git add HANDOFF.md
git commit -m "docs: registra sessao do padrao de titulo entre produtos parecidos"
```

- [ ] **Step 4: Push (só se o usuário pedir explicitamente)**

Este projeto tem o hábito de pedir confirmação antes de `git push origin main` — não empurrar sem o usuário confirmar, mesmo com todos os commits prontos.
