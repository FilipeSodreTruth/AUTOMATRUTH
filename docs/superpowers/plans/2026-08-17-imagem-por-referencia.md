# Imagem extra gerada a partir de referência visual — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deixar o operador subir até 2 imagens de referência visual por produto (de qualquer nicho) e o sistema gerar, via worker pago, uma imagem nova do produto do cliente aplicando só a composição/estilo da referência (nunca a marca), como um 5º e 6º slot opcional além dos 4 de sempre.

**Architecture:** Dois slots novos (`5-referencia-1`, `6-referencia-2`) na tabela `ProductImage` já existente, deliberadamente FORA da lista universal `ALL_SLOTS` (não são gerados automaticamente). Um endpoint de upload cria a linha do slot com `status="generating"` e a URL da referência; o worker pago (`scripts/text-image-worker.ts`) ganha uma segunda passada por produto que extrai o estilo da referência (chamada multimodal via OpenRouter, mesmo padrão do "diretor de arte") e gera a imagem com esse estilo + a paleta já definida do produto. Aprovação/rejeição reaproveitam 100% o endpoint `PATCH /api/products/[id]/images` já existente, sem mudança de código nele.

**Tech Stack:** Next.js App Router, Prisma/Postgres, Supabase Storage, OpenRouter (extração multimodal), OpenAI Images API (`gpt-image-1.5`), Vitest.

## Global Constraints

- pt-BR em toda mensagem de erro/UI/comentário de código (convenção do repo).
- Rotas de API devolvem `NextResponse.json({ ok, ...", error?" })` com status HTTP condizente.
- Sem FK em tabelas de ledger (`PaidImageLog`, `CreditConsumption`) — não se aplica a esta leva, mas não violar ao tocar nelas.
- `lib/` organizado por domínio, um arquivo por conceito — arquivos novos seguem o padrão espelhado já usado (`lib/image-art-direction.ts` → `lib/image-reference-style.ts`).
- Sem robô local (Codex) nesta feature — sempre worker pago.
- Slots 5/6 nunca entram em `ALL_SLOTS`/`TEXT_SLOTS` (não podem virar geração automática universal).
- Testes leves: cobrir só a lógica pura/crítica (prompt builders, elegibilidade, a rota de upload); sem teste de componente `.tsx` dedicado (convenção já estabelecida no repo) nem suíte exaustiva de edge cases.
- Nunca commitar sem rodar a suíte de testes + `tsc --noEmit` antes (ver Tarefa 9).

---

### Task 1: Corrigir `finalizeProduct` para não contar os slots extras como "4 fotos aprovadas"

Hoje `finalizeProduct` (`lib/product-report.ts`) conta **qualquer** `ProductImage` com `status="approved"` pra decidir se o produto atingiu as 4 fotos necessárias (`approvedImages.length >= SLOTS_NECESSARIOS`). Se os slots 5/6 (desta feature) também puderem chegar a `approved`, um produto com só 2 dos 4 slots principais aprovados + os 2 extras aprovados bateria a contagem "4" incorretamente e liberaria crédito do cliente sem as 4 fotos reais aprovadas. Isso precisa estar corrigido **antes** de qualquer slot 5/6 existir em produção.

**Files:**
- Modify: `lib/product-report.ts`
- Modify: `lib/client-consume.ts:24` (select do Prisma)
- Modify: `app/relatorios/page.tsx:93` (select do Prisma)
- Test: `tests/product-report.test.ts`

**Interfaces:**
- Produces: `ReportProduct.images` passa a exigir `slot: string` (breaking change de tipo, intencional — todo caller precisa selecionar `slot` no Prisma).

- [ ] **Step 1: Escrever o teste que expõe o bug (deve falhar)**

Em `tests/product-report.test.ts`, adicione `slot` aos fixtures existentes (o tipo vai exigir) e um teste novo:

```ts
// No topo do arquivo, troque a fixture QUATRO_FOTOS para incluir slot:
const QUATRO_FOTOS = [
  { slot: "1-fundo-branco", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
  { slot: "2-especificacoes", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
  { slot: "3-avaliacoes", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
  { slot: "4-ambientada", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") }
];
```

Também corrija a linha 56 (teste `"fotos rejeitadas nao contam"`), que cria um objeto de imagem inline sem `slot` — vai quebrar a checagem de tipo depois desta tarefa:

```ts
  it("fotos rejeitadas nao contam", () => {
    const mix = [...QUATRO_FOTOS.slice(0, 3), { slot: "4-ambientada", status: "rejected", updatedAt: t("2026-07-01T11:30:00Z") }];
    expect(finalizeProduct(prod({ aiGenerations: [APROVADO], images: mix }))).toBeNull();
  });
```

Adicione, dentro de `describe("finalizeProduct", ...)`:

```ts
  it("NAO finaliza contando slots extras (5/6) no lugar dos 4 principais", () => {
    const tresPrincipaisMaisDoisExtras = [
      { slot: "1-fundo-branco", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
      { slot: "2-especificacoes", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
      { slot: "3-avaliacoes", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
      { slot: "5-referencia-1", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
      { slot: "6-referencia-2", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") }
    ];
    expect(
      finalizeProduct(prod({ aiGenerations: [APROVADO], images: tresPrincipaisMaisDoisExtras }))
    ).toBeNull();
  });
```

- [ ] **Step 2: Rodar o teste e confirmar que falha**

Run: `npx vitest run tests/product-report.test.ts -t "NAO finaliza contando slots extras"`
Expected: FAIL (hoje `finalizeProduct` conta as 5 linhas aprovadas, `5 >= 4`, retorna não-null).

Nota: os testes existentes também vão quebrar de cara por causa do tipo (`ReportProduct.images` ainda não tem `slot` obrigatório) — isso é esperado, corrigido no próximo passo.

- [ ] **Step 3: Corrigir o tipo e o filtro em `lib/product-report.ts`**

No topo do arquivo, importe `ALL_SLOTS`:

```ts
import { fromJsonString } from "@/lib/json";
import { ALL_SLOTS } from "@/lib/image-roles";
```

Troque o tipo `images` em `ReportProduct` (linha 32):

```ts
  images: Array<{ slot: string; status: string; updatedAt: Date }>;
```

Em `finalizeProduct`, filtre por slot principal antes de contar (linha 76):

```ts
  const approvedImages = p.images.filter(
    (i) => i.status === "approved" && (ALL_SLOTS as readonly string[]).includes(i.slot)
  );
```

- [ ] **Step 4: Atualizar os dois callers que fazem o select do Prisma**

`lib/client-consume.ts:24` — troque:

```ts
      images: { select: { status: true, updatedAt: true } },
```
por:
```ts
      images: { select: { slot: true, status: true, updatedAt: true } },
```

`app/relatorios/page.tsx:93` — mesma troca (`select: { status: true, updatedAt: true }` → `select: { slot: true, status: true, updatedAt: true }`).

- [ ] **Step 5: Rodar os testes e confirmar que passam**

Run: `npx vitest run tests/product-report.test.ts`
Expected: PASS (todos, incluindo o novo).

- [ ] **Step 6: Typecheck e commit**

Run: `npx tsc --noEmit`
Expected: sem erros novos relacionados a `ReportProduct`/`finalizeProduct`.

```bash
git add lib/product-report.ts lib/client-consume.ts app/relatorios/page.tsx tests/product-report.test.ts
git commit -m "fix(relatorios): finalizeProduct ignora slots extras na contagem de 4 fotos aprovadas"
```

---

### Task 2: Schema — campo `styleReferenceUrl` e slots de referência

**Files:**
- Modify: `prisma/schema.prisma` (model `ProductImage`)
- Modify: `lib/image-roles.ts`
- Create: migration via `npm run prisma:migrate`

**Interfaces:**
- Produces: `lib/image-roles.ts` exporta `REFERENCE_SLOTS: readonly ["5-referencia-1", "6-referencia-2"]`. `ProductImage.styleReferenceUrl: string | null` no Prisma Client gerado.

- [ ] **Step 1: Adicionar o campo no schema**

Em `prisma/schema.prisma`, no model `ProductImage`, logo abaixo de `refImageUrl`:

```prisma
  refImageUrl     String?       // foto de referencia usada (foto principal do anuncio vinculado)
  styleReferenceUrl String?     // imagem de referencia de ESTILO (slots 5/6, "imagem por referencia") - so composicao/layout, nunca a marca da referencia
```

Atualize também o comentário do campo `slot` logo acima, pra documentar os 2 valores extras opcionais:

```prisma
  slot            String        // 1-fundo-branco | 2-especificacoes | 3-avaliacoes | 4-ambientada (sempre) | 5-referencia-1 | 6-referencia-2 (opcionais, por referencia visual)
```

- [ ] **Step 2: Gerar a migration**

Run: `npm run prisma:migrate -- --name add_style_reference_url`
Expected: cria `prisma/migrations/<timestamp>_add_style_reference_url/migration.sql` com um `ALTER TABLE "ProductImage" ADD COLUMN "styleReferenceUrl" TEXT;` e aplica no banco de dev.

- [ ] **Step 3: Adicionar `REFERENCE_SLOTS` em `lib/image-roles.ts`**

Logo abaixo de `export const ALL_SLOTS = [...] as const;`:

```ts
// Slots EXTRAS opcionais (5/6): nascem de uma imagem de referencia de estilo
// subida pelo operador (POST /api/products/[id]/style-reference-images) -
// nunca gerados automaticamente pra todo produto. Por isso ficam FORA de
// ALL_SLOTS/TEXT_SLOTS, que disparam a geracao universal do worker.
export const REFERENCE_SLOTS = ["5-referencia-1", "6-referencia-2"] as const;
```

- [ ] **Step 4: Typecheck e commit**

Run: `npx tsc --noEmit`
Expected: sem erros.

```bash
git add prisma/schema.prisma prisma/migrations lib/image-roles.ts
git commit -m "feat(imagens): campo styleReferenceUrl e slots 5/6 opcionais de referencia visual"
```

---

### Task 3: Extração de estilo da referência (`lib/image-reference-style.ts`)

**Files:**
- Create: `lib/image-reference-style.ts`
- Test: `tests/image-reference-style.test.ts`

**Interfaces:**
- Produces: `buildReferenceStyleExtractionPrompt(): string` (pura, testada). `extractReferenceStyle({ imageUrl: string }): Promise<{ styleBrief: string; raw: string }>` (chamada de rede, mesmo padrão de `generateArtDirection` em `lib/image-art-direction.ts` — **não tem teste dedicado**, mesma convenção já usada pra `generateArtDirection`, que também não é testada diretamente).
- Consumes: nenhuma interface de tarefa anterior.

- [ ] **Step 1: Escrever o teste da parte pura (deve falhar por módulo inexistente)**

Create `tests/image-reference-style.test.ts`:

```ts
import { describe, it, expect } from "vitest";
import { buildReferenceStyleExtractionPrompt } from "@/lib/image-reference-style";

describe("buildReferenceStyleExtractionPrompt", () => {
  it("probe explicitamente a IA a ignorar marca/logo/texto da referencia", () => {
    const p = buildReferenceStyleExtractionPrompt();
    expect(p.toLowerCase()).toContain("marca");
    expect(p.toLowerCase()).toContain("logo");
    expect(p).toMatch(/nunca/i);
  });

  it("pede so composicao/estilo, nao cor especifica nem o produto", () => {
    const p = buildReferenceStyleExtractionPrompt();
    expect(p.toLowerCase()).toContain("composi");
    expect(p.toLowerCase()).toContain("layout");
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/image-reference-style.test.ts`
Expected: FAIL (`Cannot find module '@/lib/image-reference-style'`).

- [ ] **Step 3: Criar `lib/image-reference-style.ts`**

```ts
// ===========================================================================
// EXTRACAO DE ESTILO de uma imagem de referencia (concorrente/qualquer nicho).
//
// Espelha lib/image-art-direction.ts: UMA chamada multimodal ao mesmo modelo
// de IA (OpenRouter) que LE a imagem de referencia e devolve um resumo textual
// curto de composicao/layout - NUNCA marca, logo ou texto literal dela. Esse
// resumo e injetado no prompt de geracao (scripts/image-prompt.mjs,
// buildReferenceStylePrompt) junto da paleta ja definida do produto, pra gerar
// uma imagem nova do PRODUTO DO CLIENTE nesse estilo.
// ===========================================================================

export function buildReferenceStyleExtractionPrompt(): string {
  return [
    "Voce e um analista de composicao visual de infograficos de e-commerce.",
    "Olhe a imagem anexada e descreva SOMENTE a composicao e o estilo visual dela:",
    "- Quantidade e disposicao dos elementos graficos (icones, callouts, blocos de texto, cards).",
    "- Formato dos cards/paineis (arredondado, quadrado, com sombra, etc.) e como produto e texto se dividem no quadro.",
    "- Estilo de tipografia em termos gerais (ex.: bold moderna, fina elegante, serifada) - sem citar a fonte especifica.",
    "- Uso de setas, linhas de indicacao ou numeracao ligando texto a partes do produto.",
    "- Forma dos icones (circulo preenchido, contorno, quadrado, etc.).",
    "",
    "REGRAS CRITICAS:",
    "- NUNCA mencione, transcreva, descreva ou insinue o nome da marca, o logotipo, o texto do rotulo ou qualquer letra/numero legivel na imagem. Se aparecer marca/logo, ignore completamente - va direto para o proximo elemento de composicao.",
    "- NAO descreva a cor especifica usada (isso vem de outra fonte, nao repita aqui) nem o produto em si (qual produto e, pra que serve).",
    "- Responda em portugues do Brasil, texto corrido, no maximo 6 frases, sem JSON, sem lista com marcadores, sem markdown.",
  ].join("\n");
}

export async function extractReferenceStyle({
  imageUrl,
}: {
  imageUrl: string;
}): Promise<{ styleBrief: string; raw: string }> {
  const apiKey = process.env.AI_API_KEY;
  const baseUrl = (process.env.AI_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  const model = process.env.AI_MODEL || "google/gemini-3-flash-preview";
  if (!apiKey) throw new Error("AI_API_KEY nao configurado");
  if (!/^https?:\/\//i.test(imageUrl)) throw new Error("URL de imagem de referencia invalida");

  const prompt = buildReferenceStyleExtractionPrompt();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": process.env.APP_BASE_URL || "http://localhost:3000",
        "X-Title": "Central Visual de Curadoria - Estilo de Referencia",
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: "Voce analisa composicao visual de imagens. Responda somente com o texto pedido, sem markdown, sem JSON.",
          },
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: imageUrl } },
            ],
          },
        ],
        temperature: 0.4,
        max_tokens: 400,
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Tempo limite da extracao de estilo excedido apos 45 segundos");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const raw = await response.json();
  if (!response.ok) throw new Error(`Erro IA ${response.status}: ${JSON.stringify(raw)}`);

  const content = String(raw.choices?.[0]?.message?.content ?? "").trim();
  if (!content) throw new Error("Extracao de estilo da referencia veio vazia.");
  return { styleBrief: content, raw: JSON.stringify(raw) };
}
```

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/image-reference-style.test.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck e commit**

Run: `npx tsc --noEmit`
Expected: sem erros.

```bash
git add lib/image-reference-style.ts tests/image-reference-style.test.ts
git commit -m "feat(imagens): extracao de estilo/composicao de uma imagem de referencia"
```

---

### Task 4: Prompt de geração (`buildReferenceStylePrompt` em `scripts/image-prompt.mjs`)

**Files:**
- Modify: `scripts/image-prompt.mjs`
- Test: `tests/image-prompt-reference-style.test.mjs`

**Interfaces:**
- Consumes: nenhuma (usa só `FIDELITY`, `FORBIDDEN_COPY`, `commonRules`, `fmtColor` já existentes no mesmo módulo).
- Produces: `buildReferenceStylePrompt({ styleBrief, title, desc, artDirection, correction, imageCount }): string`, exportada de `scripts/image-prompt.mjs` — consumida pela Tarefa 6 (worker).

- [ ] **Step 1: Escrever o teste (deve falhar por export inexistente)**

Create `tests/image-prompt-reference-style.test.mjs`:

```js
import { describe, it, expect } from "vitest";
import { buildReferenceStylePrompt } from "../scripts/image-prompt.mjs";

describe("buildReferenceStylePrompt", () => {
  it("inclui o briefing de estilo extraido", () => {
    const p = buildReferenceStylePrompt({ styleBrief: "Icones circulares numerados ao redor da imagem central.", title: "X", desc: "y" });
    expect(p).toContain("Icones circulares numerados ao redor da imagem central.");
  });

  it("usa a paleta da direcao de arte do produto, nao da referencia", () => {
    const p = buildReferenceStylePrompt({
      styleBrief: "Layout em grade 2x2.",
      title: "X",
      desc: "y",
      artDirection: { cor_destaque: { nome: "Azul", hex: "#0055FF" }, tema_mundo: "tech limpo" },
    });
    expect(p).toContain("#0055FF");
    expect(p).toContain("tech limpo");
  });

  it("inclui o bloco de correcao quando ha rejeicao anterior", () => {
    const p = buildReferenceStylePrompt({ styleBrief: "x", title: "X", desc: "y", correction: "cor errada" });
    expect(p).toContain("CORRECAO PEDIDA PELO REVISOR");
    expect(p).toContain("cor errada");
  });

  it("nunca inclui a regra do $imagegen (target openai implicito)", () => {
    const p = buildReferenceStylePrompt({ styleBrief: "x", title: "X", desc: "y" });
    expect(p).not.toContain("$imagegen");
  });

  it("mantem os guarda-corpos de preco/promocao (FORBIDDEN_COPY)", () => {
    const p = buildReferenceStylePrompt({ styleBrief: "x", title: "X", desc: "y" });
    expect(p).toContain("Proibido em qualquer texto/elemento da imagem");
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/image-prompt-reference-style.test.mjs`
Expected: FAIL (`buildReferenceStylePrompt` não exportado).

- [ ] **Step 3: Implementar `buildReferenceStylePrompt` em `scripts/image-prompt.mjs`**

Adicione ao final do arquivo (depois de `buildPrompt`):

```js
// Monta o prompt de uma imagem EXTRA gerada a partir de uma referencia visual
// (slots 5/6, "imagem por referencia"). Diferente de buildPrompt: nao usa
// IMAGE_SET (catalogo fixo dos 4 slots) - a composicao vem do styleBrief,
// extraido dinamicamente da referencia (lib/image-reference-style.ts).
// Deliberadamente NAO inclui BRAND_STYLE (o molde fixo dos cards 2/3): o
// objetivo desta imagem e justamente destoar do padrao de sempre, seguindo o
// estilo da referencia em vez do BRAND_STYLE padrao.
export function buildReferenceStylePrompt({
  styleBrief = "",
  title = "Produto",
  desc = "",
  artDirection = null,
  correction = "",
  imageCount = 1,
} = {}) {
  const hasBrief = artDirection && typeof artDirection === "object";

  const correctionBlock = String(correction || "").trim()
    ? [
        "CORRECAO PEDIDA PELO REVISOR (PRIORIDADE MAXIMA): a versao anterior desta imagem foi REJEITADA. Gere uma NOVA versao corrigindo exatamente o que o revisor apontou, mantendo a fidelidade ao produto:",
        `"${String(correction).trim()}"`,
        "",
      ].join("\n")
    : "";

  const styleBlock = [
    "ESTILO E COMPOSICAO A SEGUIR (extraido de uma imagem de referencia de OUTRO produto; aplique SOMENTE o layout/composicao descritos abaixo - NUNCA a marca, o logotipo, o texto ou o produto da referencia):",
    String(styleBrief || "").trim() || "(sem estilo especifico - use um infografico de marketplace limpo e profissional)",
  ].join("\n");

  const artDirectionLines = hasBrief
    ? [
        (artDirection.cor_destaque || artDirection.cor_secundaria || artDirection.neutro) &&
          `- Paleta -> destaque: ${fmtColor(artDirection.cor_destaque) || "n/d"}; secundaria: ${fmtColor(artDirection.cor_secundaria) || "n/d"}; neutro: ${fmtColor(artDirection.neutro) || "n/d"}. Use EXATAMENTE estas cores, NAO as da imagem de referencia de estilo.`,
        artDirection.tema_mundo && `- Tema/mundo: ${artDirection.tema_mundo}`,
        artDirection.tipografia && `- Tipografia: ${artDirection.tipografia}`,
      ].filter(Boolean)
    : [];
  const artDirectionBlock = artDirectionLines.length
    ? ["IDENTIDADE VISUAL DESTE PRODUTO (paleta/tema ja definidos para o conjunto de imagens dele):", ...artDirectionLines].join("\n")
    : "";

  return [
    ...(correctionBlock ? [correctionBlock] : []),
    "Voce e um designer profissional de criativos para marketplace. Gere UMA imagem nova do PRODUTO da(s) foto(s) de referencia anexada(s), aplicando o ESTILO E COMPOSICAO abaixo (extraido de uma referencia visual de outro produto) com a IDENTIDADE VISUAL (cores/tema) ja definida para ESTE produto.",
    "",
    styleBlock,
    "",
    ...(artDirectionBlock ? [artDirectionBlock, ""] : []),
    "Objetivo desta imagem: infografico de marketplace nivel agencia, com o PRODUTO real (fiel as fotos anexadas) protagonista, seguindo o estilo de composicao descrito acima.",
    "",
    FIDELITY,
    "",
    commonRules("openai"),
    "",
    FORBIDDEN_COPY,
    "",
    `Titulo do produto: ${title}`,
    "Descricao / informacoes (unica fonte de dados reais):",
    desc || "Nao informada",
    "",
    `Fotos de referencia do PRODUTO anexadas: ${imageCount}. Use-as como referencia visual ABSOLUTA do produto (cor, formato, rotulo, logotipo, marca, embalagem, quantidade) - copie o logotipo/marca/embalagem fielmente, nunca invente. A imagem usada para extrair ESTILO/COMPOSICAO acima e de OUTRO produto - nunca copie marca, logo ou texto dela.`,
  ].join("\n");
}
```

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/image-prompt-reference-style.test.mjs`
Expected: PASS.

- [ ] **Step 5: Rodar a suíte de `image-prompt` inteira (garantir zero regressão no `buildPrompt` existente)**

Run: `npx vitest run tests/image-prompt.test.mjs tests/image-prompt-fidelity.test.mjs tests/image-prompt-reference-style.test.mjs`
Expected: PASS (todos).

- [ ] **Step 6: Commit**

```bash
git add scripts/image-prompt.mjs tests/image-prompt-reference-style.test.mjs
git commit -m "feat(imagens): buildReferenceStylePrompt monta o prompt da imagem extra por referencia"
```

---

### Task 5: Elegibilidade — `pendingReferenceSlots` em `lib/text-image-eligibility.ts`

**Files:**
- Modify: `lib/text-image-eligibility.ts`
- Test: `tests/text-image-eligibility.test.ts`

**Interfaces:**
- Consumes: `REFERENCE_SLOTS` de `lib/image-roles.ts` (Tarefa 2).
- Produces: `pendingReferenceSlots(images: ImageRow[]): string[]` — consumida pela Tarefa 6 (worker) e implicitamente documenta a regra que a Tarefa 7 (rota de upload) segue pra decidir "slot ocupado".

- [ ] **Step 1: Escrever os testes (devem falhar por export inexistente)**

Adicione ao final de `tests/text-image-eligibility.test.ts`:

```ts
describe("pendingReferenceSlots", () => {
  it("sem nenhum slot 5/6 criado, nao ha nada pendente", () => {
    expect(pendingReferenceSlots([])).toEqual([]);
  });

  it("slot recem-criado (generating, pela rota de upload) esta pendente", () => {
    const images = [{ slot: "5-referencia-1", status: "generating", updatedAt: new Date(now) }];
    expect(pendingReferenceSlots(images)).toEqual(["5-referencia-1"]);
  });

  it("slot rejeitado volta a ficar pendente (regeneracao com correcao)", () => {
    const images = [{ slot: "6-referencia-2", status: "rejected", updatedAt: new Date(now) }];
    expect(pendingReferenceSlots(images)).toEqual(["6-referencia-2"]);
  });

  it("aprovado ou aguardando revisao NAO esta pendente", () => {
    const images = [
      { slot: "5-referencia-1", status: "approved", updatedAt: new Date(now) },
      { slot: "6-referencia-2", status: "pending_review", updatedAt: new Date(now) },
    ];
    expect(pendingReferenceSlots(images)).toEqual([]);
  });

  it("ignora slots que nao sao de referencia", () => {
    const images = [{ slot: "2-especificacoes", status: "generating", updatedAt: new Date(now) }];
    expect(pendingReferenceSlots(images)).toEqual([]);
  });
});
```

E adicione o import no topo do arquivo:

```ts
import { pendingTextSlots, pendingWorkerSlots, pendingReferenceSlots, pickPaidReference } from "@/lib/text-image-eligibility";
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/text-image-eligibility.test.ts`
Expected: FAIL (`pendingReferenceSlots` não exportado).

- [ ] **Step 3: Implementar em `lib/text-image-eligibility.ts`**

Troque o import do topo (linha 2):

```ts
import { ALL_SLOTS, TEXT_SLOTS, REFERENCE_SLOTS } from "@/lib/image-roles";
```

Adicione a função, logo depois de `pendingTextSlots`:

```ts
// Slots EXTRAS opcionais (5/6, "imagem por referencia"): so existem quando o
// operador ja subiu uma referencia (a rota de upload cria a linha em
// "generating" na hora). Diferente de pendingWorkerSlots: NUNCA cria slot do
// zero - so re-processa o que ja existe em generating (recem-criado) ou
// rejected (regeneracao apos correcao do revisor).
export function pendingReferenceSlots(images: ImageRow[]): string[] {
  const bySlot = new Map(images.map((i) => [i.slot, i]));
  return REFERENCE_SLOTS.filter((s) => {
    const row = bySlot.get(s);
    return Boolean(row) && (row!.status === "generating" || row!.status === "rejected");
  });
}
```

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/text-image-eligibility.test.ts`
Expected: PASS (todos, incluindo os pré-existentes).

- [ ] **Step 5: Typecheck e commit**

Run: `npx tsc --noEmit`

```bash
git add lib/text-image-eligibility.ts tests/text-image-eligibility.test.ts
git commit -m "feat(imagens): pendingReferenceSlots identifica slots 5/6 pendentes de geracao"
```

---

### Task 6: Worker pago — gerar os slots de referência

**Files:**
- Modify: `scripts/text-image-worker.ts`

**Interfaces:**
- Consumes: `pendingReferenceSlots` (Tarefa 5), `extractReferenceStyle` (Tarefa 3), `buildReferenceStylePrompt` (Tarefa 4), `REFERENCE_SLOTS`/`modelForSlot` (Tarefa 2 / já existente).
- Produces: nenhuma interface nova (script de execução, sem export consumido por outra tarefa). Efeito observável: linhas `ProductImage` de slot 5/6 avançam de `generating`/`rejected` para `pending_review` (sucesso) ou `error` (falha).

Sem teste automatizado dedicado (mesma convenção do resto do arquivo — a lógica testável já foi extraída pras Tarefas 3/4/5; o script em si é verificado manualmente, ver Tarefa 9).

- [ ] **Step 1: Atualizar os imports**

Em `scripts/text-image-worker.ts`, troque a linha 24 e a linha 37:

```ts
import { pendingWorkerSlots, pendingReferenceSlots } from "../lib/text-image-eligibility";
```

```ts
// @ts-expect-error -- .mjs sem .d.mts no escopo do tsc; resolvido em runtime pelo tsx
import { buildPrompt, buildReferenceStylePrompt, IMAGE_SET } from "./image-prompt.mjs";
```

E adicione, junto dos outros imports de `lib/`:

```ts
import { extractReferenceStyle } from "../lib/image-reference-style";
```

- [ ] **Step 2: Incluir os slots de referência nas duas fases de busca (FASE 1 e FASE 2)**

FASE 1 — troque o filtro de elegibilidade (por volta da linha 112-118):

```ts
  const eligibleIds = scan
    .filter((p) => {
      if (fromJsonString<string[]>(p.ownImages, []).some((u) => typeof u === "string" && u.trim())) return false;
      const isClient = Boolean(p.project?.owner?.clientAccountId);
      if (pendingWorkerSlots(p.images, now, { allSlots: isClient }).length > 0) return true;
      return pendingReferenceSlots(p.images).length > 0;
    })
    .map((p) => p.id);
```

FASE 2 — no select de `images` (linha 140), adicione `styleReferenceUrl`:

```ts
          images: { select: { slot: true, status: true, updatedAt: true, rejectionReason: true, styleReferenceUrl: true } },
```

- [ ] **Step 3: Computar `refSlots` e ajustar o guard de saída antecipada em `processProduct`**

Logo abaixo de `const slots = pendingWorkerSlots(...)` (linha 171), adicione:

```ts
    const slots = pendingWorkerSlots(product.images, now, { allSlots: isClient });
    const refSlots = pendingReferenceSlots(product.images);
    if (!slots.length && !refSlots.length) return { usd };
```

(substitui o `if (!slots.length) return { usd };` original.)

- [ ] **Step 4: Adicionar `let paused = false` e marcar nos 3 pontos de `break` existentes**

Logo antes do `for (const slot of slots) {` (linha 215), adicione:

```ts
    let paused = false; // true se o loop principal pausou o produto (sem creditos / erro permanente / referencia sem download) - os slots extras nao devem tentar gerar depois disso.
```

Nos 3 lugares do `catch` que fazem `break;` (linhas ~353, ~369, ~390), adicione `paused = true;` imediatamente antes de cada `break;`. Exemplo no primeiro (`ReferenceDownloadError`):

```ts
          await prisma.productReview.update({
            where: { id: product.id },
            data: {
              imageGenApproved: false,
              imageGenError: `Nao foi possivel baixar nenhuma das ${e.attempts.length} foto(s) de referencia (o site bloqueia o servidor). Escolha outra foto de referencia ou suba a sua em "Minhas fotos".`.slice(0, 300),
            },
          });
          paused = true;
          break; // proximo produto
```

Repita o mesmo padrão (`paused = true;` antes do `break;`) nos blocos de "conta OpenAI sem creditos" e "erro permanente (4xx)".

- [ ] **Step 5: Processar os slots de referência (novo loop, depois do `for (const slot of slots) { ... }`)**

Logo depois do `}` que fecha o loop `for (const slot of slots)` (linha 395, antes de `return { usd };`), adicione:

```ts
    if (!paused) {
      for (const slot of refSlots) {
        const row = product.images.find((i) => i.slot === slot);
        const styleReferenceUrl = row?.styleReferenceUrl;
        if (!styleReferenceUrl) continue; // defensivo: nao deveria acontecer (a rota de upload sempre grava)

        if (dry) {
          console.log(`  - ${slot}: (dry) extrairia estilo de ${styleReferenceUrl} e geraria`);
          continue;
        }

        const correction = row?.status === "rejected" ? row.rejectionReason || "" : "";
        let styleBrief = "";
        try {
          const extracted = await extractReferenceStyle({ imageUrl: styleReferenceUrl });
          styleBrief = extracted.styleBrief;
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : String(e);
          console.error(`    ⛔ ${slot}: falha ao extrair estilo da referencia (${msg}).`);
          await prisma.productImage.update({
            where: { productReviewId_slot: { productReviewId: product.id, slot } },
            data: { status: "error", error: `Falha ao analisar a imagem de referencia: ${msg}`.slice(0, 300) },
          });
          continue;
        }

        const { model: slotModel, quality: slotQuality } = modelForSlot(slot);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const prompt: string = (buildReferenceStylePrompt as any)({
          styleBrief,
          title,
          desc,
          artDirection,
          correction,
          imageCount: 1,
        });
        const maxBytes = imageBudget(product.project?.erp);
        try {
          const t0 = Date.now();
          await lane.rateLimit();
          const result = await withRateLimitRetry(() => generateOpenAiImage({
            apiKey: lane.apiKey,
            baseUrl: billingBaseUrl,
            model: slotModel,
            quality: slotQuality,
            prompt,
            moderation,
            referenceUrl: referenceUrls,
          }));
          const imgUsd = estimateImageUsd(slotModel, slotQuality, true);
          usd += imgUsd;
          await recordPaidImage({
            productReviewId: product.id,
            productName: product.originalName,
            sku: product.sku,
            slot,
            projectId: product.projectId,
            projectName: product.project?.name ?? null,
            userId: product.project?.ownerId ?? null,
            userEmail: product.project?.owner?.email ?? null,
            team: lane.team,
            model: slotModel,
            quality: slotQuality,
            costUsd: imgUsd,
            tokens: result.usage,
          });
          const card = await finalizeAiCard(result.pngBytes, maxBytes);
          if (!card) {
            console.log(`  - ${slot}: sem imagem valida (pulado)`);
            continue;
          }
          const ext = card.format === "jpeg" ? "jpg" : "png";
          const contentType = card.format === "jpeg" ? "image/jpeg" : "image/png";
          const storagePath = `${product.projectId}/${product.id}/${slot}.${ext}`;
          const { publicUrl } = await uploadImage(storagePath, card.bytes, contentType);
          await prisma.productImage.update({
            where: { productReviewId_slot: { productReviewId: product.id, slot } },
            data: {
              status: "pending_review",
              storagePath,
              publicUrl,
              refImageUrl: result.referenceUrl,
              promptUsed: prompt.slice(0, 2000),
              tokensTotal: result.usage.total,
              tokensInput: result.usage.input,
              tokensOutput: result.usage.output,
              rejectionReason: null,
              error: null,
            },
          });
          console.log(`    OK ${slot} em ${Math.round((Date.now() - t0) / 1000)}s (~$${imgUsd.toFixed(3)}): ${publicUrl}`);
        } catch (e: unknown) {
          const message = e instanceof Error ? e.message : String(e);
          console.error(`    ✗ ${slot}: ${message}`);
          await prisma.productImage.update({
            where: { productReviewId_slot: { productReviewId: product.id, slot } },
            data: { status: "error", error: message.slice(0, 300) },
          });
        }
      }
    }
```

- [ ] **Step 6: Typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros novos.

- [ ] **Step 7: Rodar a suíte inteira (garantir zero regressão no worker)**

Run: `npx vitest run`
Expected: PASS (todos os arquivos, incluindo `tests/text-image-eligibility.test.ts` e qualquer teste que dependa dos módulos importados aqui).

- [ ] **Step 8: Commit**

```bash
git add scripts/text-image-worker.ts
git commit -m "feat(imagens): worker pago gera os slots 5/6 a partir da imagem de referencia"
```

---

### Task 7: Rota de upload/remoção da referência

**Files:**
- Create: `app/api/products/[id]/style-reference-images/route.ts`
- Test: `tests/style-reference-images-route.test.ts`

**Interfaces:**
- Consumes: `REFERENCE_SLOTS` (Tarefa 2).
- Produces: `POST` cria/atualiza a linha do slot livre (`status="generating"`, `styleReferenceUrl` setado) — é o que a Tarefa 6 (worker) consome. `DELETE` remove a linha e o arquivo gerado do Storage.

- [ ] **Step 1: Escrever o teste da rota (deve falhar por módulo inexistente)**

Create `tests/style-reference-images-route.test.ts`:

```ts
import { describe, it, expect, vi, beforeEach } from "vitest";

const { productFindUnique, projectFindUnique, imageFindMany, imageUpsert, imageFindUniqueSingle, imageDeleteMany } = vi.hoisted(() => ({
  productFindUnique: vi.fn(),
  projectFindUnique: vi.fn(),
  imageFindMany: vi.fn(),
  imageUpsert: vi.fn(),
  imageFindUniqueSingle: vi.fn(),
  imageDeleteMany: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    productReview: { findUnique: productFindUnique },
    project: { findUnique: projectFindUnique },
    productImage: { findMany: imageFindMany, upsert: imageUpsert, findUnique: imageFindUniqueSingle, deleteMany: imageDeleteMany },
  },
}));
vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ ensureProjectAccess: vi.fn() }));
vi.mock("@/lib/supabase-storage", () => ({ uploadImage: vi.fn(), deleteImage: vi.fn() }));
vi.mock("@/lib/image-normalize", () => ({ normalizeForUpload: vi.fn() }));

import { POST, DELETE } from "@/app/api/products/[id]/style-reference-images/route";
import { getSessionUser } from "@/lib/session";
import { ensureProjectAccess } from "@/lib/project-context";
import { uploadImage, deleteImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";

const params = { params: Promise.resolve({ id: "p1" }) };

function uploadRequest(file: File) {
  const form = new FormData();
  form.append("file", file);
  return new Request("http://localhost/api", { method: "POST", body: form });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getSessionUser).mockResolvedValue({ id: "u1", email: "op@x.com", role: "admin" } as never);
  productFindUnique.mockResolvedValue({ id: "p1", projectId: "proj1" });
  projectFindUnique.mockResolvedValue({ ownerId: "u1" });
  vi.mocked(ensureProjectAccess).mockResolvedValue(true);
  imageFindMany.mockResolvedValue([]);
  imageUpsert.mockResolvedValue({ id: "img1" });
  vi.mocked(normalizeForUpload).mockResolvedValue({ bytes: new Uint8Array([1]), contentType: "image/jpeg", ext: "jpg" });
  vi.mocked(uploadImage).mockResolvedValue({ path: "x", publicUrl: "https://cdn/x.jpg" });
});

describe("POST /api/products/[id]/style-reference-images", () => {
  it("sem imagens existentes, usa o slot 5-referencia-1", async () => {
    const res = await POST(uploadRequest(new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.slot).toBe("5-referencia-1");
    expect(imageUpsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { productReviewId_slot: { productReviewId: "p1", slot: "5-referencia-1" } },
        create: expect.objectContaining({ status: "generating", styleReferenceUrl: "https://cdn/x.jpg" }),
      })
    );
  });

  it("com 5-referencia-1 ja ocupado (generating), usa 6-referencia-2", async () => {
    imageFindMany.mockResolvedValue([{ slot: "5-referencia-1", status: "generating" }]);
    const res = await POST(uploadRequest(new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.slot).toBe("6-referencia-2");
  });

  it("com os 2 slots ocupados, devolve 400 sem chamar upload", async () => {
    imageFindMany.mockResolvedValue([
      { slot: "5-referencia-1", status: "pending_review" },
      { slot: "6-referencia-2", status: "approved" },
    ]);
    const res = await POST(uploadRequest(new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    expect(res.status).toBe(400);
    expect(uploadImage).not.toHaveBeenCalled();
  });

  it("slot rejeitado conta como livre (pode subir uma referencia nova)", async () => {
    imageFindMany.mockResolvedValue([{ slot: "5-referencia-1", status: "rejected" }]);
    const res = await POST(uploadRequest(new File(["a"], "ref.jpg", { type: "image/jpeg" })), params);
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.slot).toBe("5-referencia-1");
  });
});

describe("DELETE /api/products/[id]/style-reference-images", () => {
  it("remove a linha e apaga o arquivo gerado do Storage quando existe", async () => {
    imageFindUniqueSingle.mockResolvedValue({ storagePath: "proj1/p1/5-referencia-1.png" });
    const res = await DELETE(
      new Request("http://localhost/api", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ slot: "5-referencia-1" }) }),
      params
    );
    expect(res.status).toBe(200);
    expect(deleteImage).toHaveBeenCalledWith("proj1/p1/5-referencia-1.png");
    expect(imageDeleteMany).toHaveBeenCalledWith({ where: { productReviewId: "p1", slot: "5-referencia-1" } });
  });

  it("slot invalido devolve 400", async () => {
    const res = await DELETE(
      new Request("http://localhost/api", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ slot: "2-especificacoes" }) }),
      params
    );
    expect(res.status).toBe(400);
  });
});
```

- [ ] **Step 2: Rodar e confirmar que falha**

Run: `npx vitest run tests/style-reference-images-route.test.ts`
Expected: FAIL (módulo da rota não existe).

- [ ] **Step 3: Criar a rota**

Create `app/api/products/[id]/style-reference-images/route.ts`:

```ts
import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { uploadImage, deleteImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";
import { REFERENCE_SLOTS } from "@/lib/image-roles";

async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    select: { id: true, projectId: true },
  });
  if (!product) return { error: NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 }) };
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return { error: NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 }) };
    }
  }
  return { product };
}

const EXT_BY_TYPE: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

// Sobe uma imagem de referencia de ESTILO (de outro produto/anuncio, qualquer
// nicho) e cria o slot extra (5 ou 6 - a primeira posicao livre). So a
// composicao dela e usada pela IA depois (worker pago) - nunca a marca/logo.
// Ao criar a linha ja em "generating", o worker pega na proxima rodada, sem
// precisar de revisao de prompt no meio (fluxo direto).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const projectId = access.product!.projectId || "sem-projeto";

  const existing = await prisma.productImage.findMany({
    where: { productReviewId: id, slot: { in: [...REFERENCE_SLOTS] } },
    select: { slot: true, status: true },
  });
  const occupied = new Set(existing.filter((i) => i.status !== "rejected").map((i) => i.slot));
  const slot = REFERENCE_SLOTS.find((s) => !occupied.has(s));
  if (!slot) {
    return NextResponse.json(
      { ok: false, error: "Ja tem as 2 imagens extras por referencia. Remova uma antes de subir outra." },
      { status: 400 }
    );
  }

  try {
    const contentType = request.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json({ ok: false, error: "Envie a imagem como arquivo." }, { status: 400 });
    }
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: "Envie um arquivo de imagem." }, { status: 400 });
    }

    const raw = new Uint8Array(await file.arrayBuffer());
    const img = await normalizeForUpload(raw, file.type || "image/png", EXT_BY_TYPE[file.type] || "png");
    const path = `${projectId}/${id}/styleref/${slot}-${Date.now()}.${img.ext}`;
    const up = await uploadImage(path, img.bytes, img.contentType);

    await prisma.productImage.upsert({
      where: { productReviewId_slot: { productReviewId: id, slot } },
      create: {
        productReviewId: id,
        slot,
        label: slot === "5-referencia-1" ? "Referência 1" : "Referência 2",
        status: "generating",
        styleReferenceUrl: up.publicUrl,
        rejectionReason: null,
        error: null,
      },
      update: {
        status: "generating",
        styleReferenceUrl: up.publicUrl,
        rejectionReason: null,
        error: null,
      },
    });
    return NextResponse.json({ ok: true, slot });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Falha ao salvar a referencia.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

// Remove a imagem extra (linha do slot inteira) - libera a posicao pra subir
// outra referencia. So apaga do Storage o RESULTADO gerado (storagePath); a
// imagem de referencia original fica orfa no bucket (custo de storage
// desprezivel, nao vale a complexidade de re-parsear o path a partir da URL).
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const body = await request.json().catch(() => ({}));
  const slot = String(body?.slot || "");
  if (!(REFERENCE_SLOTS as readonly string[]).includes(slot)) {
    return NextResponse.json({ ok: false, error: "Slot invalido." }, { status: 400 });
  }
  const existing = await prisma.productImage.findUnique({
    where: { productReviewId_slot: { productReviewId: id, slot } },
    select: { storagePath: true },
  });
  if (existing?.storagePath) await deleteImage(existing.storagePath);
  await prisma.productImage.deleteMany({ where: { productReviewId: id, slot } });
  return NextResponse.json({ ok: true });
}
```

- [ ] **Step 4: Rodar o teste e confirmar que passa**

Run: `npx vitest run tests/style-reference-images-route.test.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck e commit**

Run: `npx tsc --noEmit`

```bash
git add app/api/products/[id]/style-reference-images/route.ts tests/style-reference-images-route.test.ts
git commit -m "feat(imagens): rota de upload/remocao da imagem de referencia (slots 5/6)"
```

---

### Task 8: UI — painel de imagens do produto

**Files:**
- Modify: `components/ProductImagesPanel.tsx`

**Interfaces:**
- Consumes: `POST`/`DELETE /api/products/[id]/style-reference-images` (Tarefa 7), `PATCH /api/products/[id]/images` (já existente, sem mudança).

Sem teste automatizado (convenção já estabelecida no repo: sem infraestrutura de teste de componente `.tsx`). Verificação manual na Tarefa 9.

- [ ] **Step 1: Importar o ícone que falta**

Troque a linha de import do `lucide-react` (linha 5):

```tsx
import { Check, CheckCheck, Download, ImageIcon, Loader2, Plus, RefreshCw, Trash2, X } from "lucide-react";
```

- [ ] **Step 2: Declarar a lista de slots de referência e o novo estado**

Logo abaixo da constante `SLOTS` (linha 37), adicione:

```tsx
// Slots EXTRAS opcionais (5/6): nascem de uma imagem de referencia visual
// subida pelo operador - nunca contam no "X/4" nem na checagem de completo.
const REFERENCE_SLOTS: { key: string; label: string }[] = [
  { key: "5-referencia-1", label: "Referência 1" },
  { key: "6-referencia-2", label: "Referência 2" },
];
```

Dentro do componente, junto dos outros `useState` (depois de `removingSlot`, linha 61), adicione:

```tsx
  const [uploadingRefSlot, setUploadingRefSlot] = useState<string | null>(null);
  const [removingRefSlot, setRemovingRefSlot] = useState<string | null>(null);
```

- [ ] **Step 3: Fazer o poll continuar enquanto um slot de referência está gerando**

Troque a linha do `complete` (linha 75):

```tsx
  const refGenerating = visible.some(
    (image) => REFERENCE_SLOTS.some((s) => s.key === image.slot) && image.status === "generating"
  );
  // Completo = 4 imagens da IA prontas E nenhum slot de referencia em geracao -> para de atualizar sozinho.
  const complete = generated >= 4 && aiVisible.every((image) => image.status !== "generating") && !refGenerating;
```

- [ ] **Step 4: Handlers de upload e remoção**

Logo depois de `removeExtra` (linha 222), adicione:

```tsx
  // Sobe a imagem de referencia (arquivo) - a rota decide o slot livre (5 ou 6)
  // e ja cria a linha "gerando"; o worker pago pega dali e gera automaticamente
  // (sem etapa de revisao de prompt no meio).
  async function handleRefUpload(slot: string, event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadingRefSlot(slot);
    setMessage(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch(`/api/products/${productId}/style-reference-images`, { method: "POST", body: form });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao enviar a referência.");
      await refresh();
      setMessage({ type: "success", text: "Referência enviada. A imagem nova é gerada automaticamente." });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao enviar a referência." });
    } finally {
      setUploadingRefSlot(null);
      event.target.value = "";
    }
  }

  async function removeRefSlot(slot: string) {
    setRemovingRefSlot(null);
    try {
      await fetch(`/api/products/${productId}/style-reference-images`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slot })
      });
      await refresh();
    } catch {
      /* silencioso */
    }
  }
```

- [ ] **Step 5: Renderizar a seção nova**

Logo depois do bloco `{/* Fotos PROPRIAS extras ... */}` (fecha na linha 412, antes do `<p className="mt-4 ...">` final), adicione:

```tsx
      {/* Imagens EXTRAS por referencia visual: ate 2, opcionais. Sobe uma foto
          de outro produto/anuncio, a IA usa so o estilo/composicao dela (nunca
          a marca) pra gerar uma imagem nova do produto, com a paleta ja usada
          nas 4 imagens de cima. Sempre worker pago. */}
      <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--line)" }}>
        <h3 className="mb-1 text-sm font-semibold" style={{ color: "var(--ink)" }}>
          Imagens extras por referência <span className="font-normal" style={{ color: "var(--muted)" }}>— até 2, opcionais</span>
        </h3>
        <p className="mb-3 text-xs" style={{ color: "var(--muted)" }}>
          Suba uma foto de outro produto/anúncio que você achou boa. A IA usa só o estilo e a composição dela (nunca a marca) para gerar uma imagem nova do seu produto.
        </p>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {REFERENCE_SLOTS.map((slotDef) => {
            const image = bySlot.get(slotDef.key);
            const badge = image ? STATUS_BADGE[image.status] ?? STATUS_BADGE.pending_review : null;
            const busy = busySlot === slotDef.key;
            return (
              <div key={slotDef.key} className="flex flex-col gap-2">
                <div className="relative aspect-square overflow-hidden rounded-control border" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
                  {image?.publicUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <a href={image.publicUrl} target="_blank" rel="noreferrer">
                      <img src={image.publicUrl} alt={slotDef.label} className="h-full w-full object-cover" />
                    </a>
                  ) : image?.status === "generating" ? (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-xs" style={{ color: "var(--info)" }}>
                      <Loader2 size={20} className="animate-spin" />
                      <span>Gerando...</span>
                    </div>
                  ) : (
                    <label className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-1 text-center text-xs" style={{ color: "var(--muted)" }}>
                      {uploadingRefSlot === slotDef.key ? <Loader2 size={20} className="animate-spin" /> : <Plus size={20} />}
                      <span>Subir referência</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(event) => handleRefUpload(slotDef.key, event)}
                        disabled={uploadingRefSlot === slotDef.key}
                      />
                    </label>
                  )}
                </div>

                <p className="text-xs font-medium" style={{ color: "var(--ink)" }}>{slotDef.label}</p>

                {image?.publicUrl ? (
                  <>
                    {badge && <Chip tone={badge.tone}>{badge.text}</Chip>}
                    <div className="flex gap-1.5">
                      <Button
                        variant="primary"
                        className="h-8 flex-1 px-2 text-xs"
                        disabled={busy || bulkApproving || image.status === "approved"}
                        onClick={() => setStatus(slotDef.key, "approved")}
                      >
                        {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                        Aprovar
                      </Button>
                      <Button
                        variant="secondary"
                        className="h-8 px-2 text-xs"
                        disabled={busy || bulkApproving || image.status === "rejected"}
                        onClick={() => {
                          setRejectingSlot(rejectingSlot === slotDef.key ? null : slotDef.key);
                          setReason("");
                        }}
                        title="Rejeitar - escreva o que corrigir e a IA refaz com a mesma referência"
                      >
                        <X size={14} />
                      </Button>
                      <button
                        type="button"
                        onClick={() => setRemovingRefSlot(slotDef.key)}
                        className="rounded-control border px-2 text-xs hover:opacity-80"
                        style={{ borderColor: "var(--line)", color: "var(--danger)" }}
                        title="Remover e trocar de referência"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    {rejectingSlot === slotDef.key && (
                      <div
                        className="mt-1 space-y-1.5 rounded-card border p-2"
                        style={{ borderColor: "color-mix(in srgb, var(--danger) 35%, transparent)", background: "color-mix(in srgb, var(--danger) 8%, transparent)" }}
                      >
                        <textarea
                          value={reason}
                          onChange={(event) => setReason(event.target.value)}
                          rows={3}
                          autoFocus
                          placeholder="O que deu errado? (opcional)"
                          className="w-full resize-y rounded-control border p-2 text-xs leading-5 outline-none"
                          style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
                        />
                        <div className="flex items-center gap-2">
                          <Button
                            variant="secondary"
                            className="h-7 flex-1 px-2 text-xs"
                            disabled={busy}
                            onClick={() => setStatus(slotDef.key, "rejected", reason)}
                          >
                            <X size={13} /> Rejeitar e refazer
                          </Button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingSlot(null);
                              setReason("");
                            }}
                            className="text-xs font-medium hover:opacity-80"
                            style={{ color: "var(--muted)" }}
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                ) : image?.status === "generating" ? (
                  <Chip tone="info">Gerando...</Chip>
                ) : (
                  <span className="text-[11px]" style={{ color: "var(--muted)" }}>Opcional</span>
                )}
              </div>
            );
          })}
        </div>
        <ConfirmDialog
          open={removingRefSlot !== null}
          title="Remover imagem extra"
          tone="danger"
          description="Remover esta imagem e a referência usada? Você pode subir outra depois."
          confirmLabel="Remover"
          onConfirm={() => removingRefSlot && removeRefSlot(removingRefSlot)}
          onCancel={() => setRemovingRefSlot(null)}
        />
      </div>
```

- [ ] **Step 6: Typecheck**

Run: `npx tsc --noEmit`
Expected: sem erros.

- [ ] **Step 7: Commit**

```bash
git add components/ProductImagesPanel.tsx
git commit -m "feat(imagens): painel ganha ate 2 imagens extras por referencia visual"
```

---

### Task 9: Verificação final

**Files:** nenhum (só execução).

- [ ] **Step 1: Suíte de testes completa**

Run: `npm test`
Expected: PASS, sem regressão em nenhum dos arquivos existentes. Anote a contagem de arquivos/testes (convenção do `HANDOFF.md`).

- [ ] **Step 2: Typecheck completo**

Run: `npx tsc --noEmit`
Expected: 0 erros.

- [ ] **Step 3: Lint**

Run: `npm run lint`
Expected: 0 erros novos.

- [ ] **Step 4: Verificação manual no navegador**

1. Suba o worker localmente: `npm run image-worker -- --watch` (precisa `OPENAI_BILLING_KEY` e `AI_API_KEY` configurados no `.env`).
2. Rode `npm run dev`, abra um produto que já tenha as 4 imagens aprovadas (pra confirmar que o poll reativa sozinho ao subir uma referência).
3. Na seção "Imagens extras por referência", clique em "Subir referência" no primeiro slot vazio e envie uma imagem de infográfico qualquer (de outro produto).
4. Confirme: a UI mostra "Gerando..." imediatamente; o log do worker mostra a extração de estilo e depois a geração (`OK 5-referencia-1 em ...`); a imagem aparece na UI sem precisar clicar em "Atualizar" (poll reativado).
5. Rejeite a imagem gerada com um motivo qualquer; confirme que ela some da UI e reaparece "Gerando..." na rodada seguinte do worker, com o log mostrando a correção aplicada.
6. Aprove a imagem; confirme no banco (`prisma studio` ou uma query) que **nenhuma** `CreditConsumption` nova foi criada só por causa dessa aprovação (o crédito só é debitado quando as 4 fotos principais + texto estão aprovados, conferir com a Tarefa 1).
7. Suba uma segunda referência (vai para `6-referencia-2`); confirme que uma terceira tentativa (com os 2 slots ocupados) devolve o erro "Já tem as 2 imagens extras...".
8. Remova uma das duas (botão de lixeira); confirme que a posição libera e aceita uma referência nova.

- [ ] **Step 5: Atualizar `HANDOFF.md`**

Adicione uma entrada no changelog técnico (`HANDOFF.md`) descrevendo a feature, a data do commit, e a contagem de arquivos/testes da suíte completa (Step 1).

- [ ] **Step 6: Atualizar `lib/patch-notes.ts`**

Essa é uma feature visível ao usuário final (novo botão/seção na tela de produto). Adicione uma entrada no TOPO do array `PATCH_NOTES`:

```ts
{
  date: "2026-08-17",
  title: "Imagens extras por referência visual",
  description: "Agora dá pra subir até 2 fotos de outros produtos que você achou boas — a IA usa só o estilo e a composição delas (nunca a marca) pra criar imagens novas do seu produto, além das 4 de sempre."
},
```

- [ ] **Step 7: Commit final**

```bash
git add HANDOFF.md lib/patch-notes.ts
git commit -m "docs: changelog e novidade da feature de imagem extra por referencia visual"
```
