# Conjunto roupa — Fase 5: tabela de medidas desenhada por código

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dar ao produto de um projeto `roupa` uma tabela de medidas: o operador digita os centímetros (com as linhas já preenchidas a partir das variações) e o servidor desenha a imagem por código, sem IA, custo zero e número exato.

**Architecture:** Um campo JSON no `ProductReview` guarda a tabela digitada. Ao salvar, uma rota renderiza o card com satori (o mesmo `card-compositor` dos slots 2/3), sobe pro Storage e cria/atualiza um `ProductImage` no slot `tabela-medidas`. Esse slot fica **fora de `ALL_SLOTS`** — é imagem extra, não conta para "produto pronto" nem para o portão de exportação.

**Tech Stack:** Next.js App Router, Prisma/Postgres, satori + resvg + sharp (já em uso), Supabase Storage, vitest.

## Global Constraints

- **A tabela nunca é gerada por IA e nunca lê número de imagem.** Os valores vêm do que o operador digitou. Se o campo estiver vazio, o slot não existe.
- **Conta cliente não tem nada desta funcionalidade** — o slot só existe quando `imageSetOf(project) === "roupa"`, e `imageSetOf` já devolve `"padrao"` para projeto de conta cliente.
- **Não tocar na contagem de "produto pronto"**: o slot novo fica fora de `ALL_SLOTS`; `lib/erp-export-shared.ts`, `maybeConsumeCredit` e `components/products/ProductsWorklist.tsx` não podem ser alterados.
- Chave do slot, exata: `tabela-medidas`. Não usar `5-` nem `6-`: `5-referencia-1` e `6-referencia-2` já existem em `REFERENCE_SLOTS`.
- Motor novo no plano de slots: `"codigo"`, ao lado de `"robo"` e `"pago"`. Nem o robô nem o worker pago podem pegar esse slot.
- pt-BR em UI, mensagens de erro e comentários.
- Rotas devolvem `NextResponse.json({ ok: boolean, ..., error?: "mensagem" })`.
- **Nunca rodar `prisma migrate dev`/`reset`**: o `.env` local aponta para produção. Migration é escrita à mão; aplicar é job manual do dono.
- Ao final: `npx vitest run` e `npx tsc --noEmit` limpos.

---

## Estrutura de arquivos

| arquivo | responsabilidade |
|---|---|
| `prisma/schema.prisma` + migration (modificar/criar) | campo `sizeChart String?` em `ProductReview` |
| `lib/size-chart.ts` (criar) | tipo da tabela, parse do texto colado, esqueleto a partir das variações, validação |
| `tests/size-chart.test.ts` (criar) | testes do parser/esqueleto/validação |
| `lib/image-sets.ts` (modificar) | motor `codigo` e o slot `tabela-medidas` no conjunto roupa |
| `lib/size-chart-card.ts` (criar) | desenho do card com satori (espelha `lib/card-compositor.ts`) |
| `tests/size-chart-card.test.ts` (criar) | smoke: PNG 1200x1200 não vazio |
| `app/api/products/[id]/size-chart/route.ts` (criar) | GET esqueleto, PUT salva+renderiza+publica, DELETE remove |
| `tests/size-chart-route.test.ts` (criar) | testes da rota |
| `components/SizeChartPanel.tsx` (criar) | grade editável na aba Imagens |
| `components/ProductImagesPanel.tsx` (modificar) | renderiza o slot novo com aprovar/rejeitar |
| `lib/patch-notes.ts`, `HANDOFF.md` (modificar) | novidade e changelog |

---

### Task 1: Campo, slot e motor `codigo`

**Files:**
- Modify: `prisma/schema.prisma` (model `ProductReview`)
- Create: `prisma/migrations/20260828120000_product_size_chart/migration.sql`
- Modify: `lib/image-sets.ts`
- Test: `tests/image-sets.test.ts`

**Interfaces:**
- Produces: `ProductReview.sizeChart: string | null`; `SlotEngine` passa a incluir `"codigo"`; `slotsOf("roupa")` ganha `{ key: "tabela-medidas", engine: "codigo" }` no fim.

- [ ] **Step 1: Campo no schema**

Em `prisma/schema.prisma`, no model `ProductReview`, junto dos outros campos de imagem:

```prisma
  // Tabela de medidas digitada pelo operador (JSON: colunas + linhas por tamanho).
  // Vira a arte "tabela-medidas", desenhada por codigo - nunca por IA, nunca lida
  // de imagem. Vazio = a arte nao existe para este produto.
  sizeChart             String?
```

- [ ] **Step 2: Migration à mão**

Criar `prisma/migrations/20260828120000_product_size_chart/migration.sql`:

```sql
-- Tabela de medidas digitada por produto (JSON). Nulo = produto sem tabela.
ALTER TABLE "ProductReview" ADD COLUMN "sizeChart" TEXT;
```

Não rode `prisma migrate dev`.

- [ ] **Step 3: Teste do slot novo**

Acrescentar a `tests/image-sets.test.ts`:

```ts
describe("slot da tabela de medidas", () => {
  it("so existe no conjunto roupa, com motor codigo", () => {
    expect(slotsOf("roupa")).toContainEqual({ key: "tabela-medidas", engine: "codigo" });
    expect(slotsOf("padrao").map((s) => s.key)).not.toContain("tabela-medidas");
  });

  it("nem o robo nem o worker pago pegam a tabela", () => {
    expect(enginesOf("roupa", "robo")).not.toContain("tabela-medidas");
    expect(enginesOf("roupa", "pago")).not.toContain("tabela-medidas");
    expect(enginesOf("roupa", "codigo")).toEqual(["tabela-medidas"]);
  });

  it("as 4 chaves que contam para produto pronto seguem iguais nos dois conjuntos", () => {
    const semTabela = (k: string) => k !== "tabela-medidas";
    expect(slotsOf("roupa").map((s) => s.key).filter(semTabela))
      .toEqual(slotsOf("padrao").map((s) => s.key));
  });
});
```

- [ ] **Step 4: Rodar e ver falhar**

Run: `npx vitest run tests/image-sets.test.ts`
Expected: FAIL — o slot e o motor não existem.

- [ ] **Step 5: Implementar em `lib/image-sets.ts`**

Acrescentar `"codigo"` ao tipo:

```ts
// "codigo" = desenhado pelo servidor (satori), sem IA e sem custo. Hoje so a
// tabela de medidas: os numeros vem do que o operador digitou, entao nao ha o
// que um modelo pudesse errar.
export type SlotEngine = "robo" | "pago" | "codigo";
```

E acrescentar o slot ao fim da lista do conjunto `roupa`:

```ts
    { key: "tabela-medidas", engine: "codigo" }
```

O conjunto `padrao` fica intocado.

- [ ] **Step 6: Rodar, checar tipos e commitar**

Run: `npx vitest run tests/image-sets.test.ts && npx tsc --noEmit`
Expected: PASS e sem erro de tipo. Se algum `switch`/`Record` sobre `SlotEngine` quebrar, trate `codigo` explicitamente — nunca com um `default` silencioso.

```bash
git add prisma/schema.prisma prisma/migrations lib/image-sets.ts tests/image-sets.test.ts
git commit -m "feat(imagens): slot tabela-medidas com motor codigo"
```

---

### Task 2: Modelo da tabela, esqueleto e parse

**Files:**
- Create: `lib/size-chart.ts`
- Test: `tests/size-chart.test.ts`

**Interfaces:**
- Produces:
  - `type SizeChart = { columns: string[]; rows: Array<{ size: string; values: string[] }>; note?: string }`
  - `parseSizeChart(value: unknown): SizeChart | null` — lê o JSON salvo; devolve `null` se vazio/inválido.
  - `sizeChartFromPaste(text: string): SizeChart | null` — primeira linha = cabeçalho, primeira coluna = tamanho; aceita colado do Excel (TAB) ou CSV.
  - `sizeChartSkeleton(variationNames: string[], columns?: string[]): SizeChart` — linhas a partir do atributo de tamanho das variações, valores vazios.
  - `validateSizeChart(chart: SizeChart): string | null` — mensagem de erro em pt-BR, ou `null` se válida.

- [ ] **Step 1: Escrever os testes que falham**

Criar `tests/size-chart.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { parseSizeChart, sizeChartFromPaste, sizeChartSkeleton, validateSizeChart } from "@/lib/size-chart";

describe("sizeChartSkeleton", () => {
  it("tira os tamanhos do atributo Tamanho das variacoes, sem repetir e na ordem de entrada", () => {
    const chart = sizeChartSkeleton([
      "Cor:Azul;Tamanho:4",
      "Cor:Azul;Tamanho:6",
      "Cor:Rosa;Tamanho:4",
      "Cor:Rosa;Tamanho:8"
    ]);
    expect(chart.rows.map((r) => r.size)).toEqual(["4", "6", "8"]);
    expect(chart.rows[0].values).toEqual(chart.columns.map(() => ""));
  });

  it("sem atributo de tamanho reconhecivel, devolve tabela sem linhas (operador monta na mao)", () => {
    expect(sizeChartSkeleton(["Baby Doll Girafa", "Outro nome qualquer"]).rows).toEqual([]);
  });

  it("aceita colunas informadas", () => {
    const chart = sizeChartSkeleton(["Tamanho:P"], ["Busto", "Cintura"]);
    expect(chart.columns).toEqual(["Busto", "Cintura"]);
    expect(chart.rows).toEqual([{ size: "P", values: ["", ""] }]);
  });
});

describe("sizeChartFromPaste", () => {
  it("le colado do Excel: primeira linha cabecalho, primeira coluna tamanho", () => {
    const chart = sizeChartFromPaste("Tamanho\tLargura\tComprimento\n4\t38\t58\n6\t40\t60")!;
    expect(chart.columns).toEqual(["Largura", "Comprimento"]);
    expect(chart.rows).toEqual([
      { size: "4", values: ["38", "58"] },
      { size: "6", values: ["40", "60"] }
    ]);
  });

  it("aceita CSV e ignora linha vazia", () => {
    const chart = sizeChartFromPaste("Tamanho,Busto\n\nP,38\nM,40\n")!;
    expect(chart.columns).toEqual(["Busto"]);
    expect(chart.rows.map((r) => r.size)).toEqual(["P", "M"]);
  });

  it("texto sem linha de dado devolve null", () => {
    expect(sizeChartFromPaste("Tamanho\tLargura")).toBeNull();
    expect(sizeChartFromPaste("   ")).toBeNull();
  });
});

describe("validateSizeChart", () => {
  const ok = { columns: ["Largura"], rows: [{ size: "4", values: ["38"] }] };

  it("tabela boa passa", () => {
    expect(validateSizeChart(ok)).toBeNull();
  });

  it("recusa tabela sem linha, sem coluna, com tamanho vazio ou com linha de tamanho errado", () => {
    expect(validateSizeChart({ columns: ["Largura"], rows: [] })).toMatch(/tamanho/i);
    expect(validateSizeChart({ columns: [], rows: [{ size: "4", values: [] }] })).toMatch(/coluna/i);
    expect(validateSizeChart({ columns: ["Largura"], rows: [{ size: "  ", values: ["38"] }] })).toMatch(/tamanho/i);
    expect(validateSizeChart({ columns: ["Largura", "Manga"], rows: [{ size: "4", values: ["38"] }] })).toMatch(/coluna/i);
  });
});

describe("parseSizeChart", () => {
  it("le o JSON salvo e recusa lixo", () => {
    expect(parseSizeChart(JSON.stringify({ columns: ["Largura"], rows: [{ size: "4", values: ["38"] }] })))
      .toEqual({ columns: ["Largura"], rows: [{ size: "4", values: ["38"] }] });
    expect(parseSizeChart(null)).toBeNull();
    expect(parseSizeChart("{}")).toBeNull();
    expect(parseSizeChart("nao e json")).toBeNull();
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/size-chart.test.ts`
Expected: FAIL — `@/lib/size-chart` não existe.

- [ ] **Step 3: Implementar**

Criar `lib/size-chart.ts`. Regras que o código precisa respeitar:

- Colunas padrão quando não informadas: `["Largura", "Comprimento"]`.
- O tamanho de cada variação sai de `variationAttributes(nome)` (`lib/variation-display.ts`), procurando a chave que casa com `/^tamanho$|^size$|^tam$/i`. Sem essa chave, a variação não vira linha.
- `sizeChartFromPaste`: separador TAB se houver TAB na primeira linha, senão vírgula ou ponto-e-vírgula; descarta linhas em branco; a primeira célula do cabeçalho é o rótulo do tamanho e não vira coluna.
- `validateSizeChart`: precisa de ao menos 1 coluna e 1 linha; todo `size` não vazio; todo `values.length === columns.length`. Mensagens em pt-BR dizendo o que corrigir.
- Não normalize unidade nem converta número: o que o operador digitou é o que aparece na arte.

- [ ] **Step 4: Rodar e ver passar; commitar**

Run: `npx vitest run tests/size-chart.test.ts`
Expected: PASS.

```bash
git add lib/size-chart.ts tests/size-chart.test.ts
git commit -m "feat(imagens): modelo, esqueleto e parse da tabela de medidas"
```

---

### Task 3: Desenho do card

**Files:**
- Create: `lib/size-chart-card.ts`
- Test: `tests/size-chart-card.test.ts`

**Interfaces:**
- Consumes: `SizeChart` da Task 2.
- Produces: `renderSizeChartCard(input: { chart: SizeChart; title: string; maxBytes: number }): Promise<EncodedImage>` — PNG/JPEG 1200×1200, mesmo contrato de retorno de `renderInfoCard`.

- [ ] **Step 1: Escrever o teste que falha**

Criar `tests/size-chart-card.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { renderSizeChartCard } from "@/lib/size-chart-card";

describe("renderSizeChartCard", () => {
  it("desenha um card 1200x1200 a partir da tabela digitada", async () => {
    const card = await renderSizeChartCard({
      title: "Baby Doll Infantil Girafa",
      chart: {
        columns: ["Largura", "Comprimento"],
        rows: [
          { size: "4", values: ["38", "58"] },
          { size: "6", values: ["40", "60"] },
          { size: "8", values: ["42", "62"] }
        ]
      },
      maxBytes: 2_000_000
    });

    expect(card.bytes.byteLength).toBeGreaterThan(1000);
    const meta = await sharp(Buffer.from(card.bytes)).metadata();
    expect(meta.width).toBe(1200);
    expect(meta.height).toBe(1200);
  }, 20000);
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/size-chart-card.test.ts`
Expected: FAIL — `@/lib/size-chart-card` não existe.

- [ ] **Step 3: Implementar**

Criar `lib/size-chart-card.ts` espelhando o estilo de `lib/card-compositor.ts` (leia o arquivo antes: use `satori` + `Resvg` + `encodeWithinBudget`, as mesmas fontes de `FONT_REGULAR_PATH`/`FONT_BOLD_PATH` e o mesmo helper `el` de elemento, copiado localmente já que ele não é exportado).

Layout, fixo e determinístico:
- fundo claro; faixa de título no topo com o nome do produto em maiúsculas e, abaixo, "TABELA DE MEDIDAS";
- a grade: linha de cabeçalho com "TAMANHO" + as colunas; uma linha por tamanho, com faixa alternada para leitura;
- rodapé com a observação `chart.note` quando existir, senão a frase padrão "As medidas podem variar até 1 cm.";
- nenhuma cor Tailwind: use valores hex diretos no estilo do satori, como o compositor já faz.

Não invente coluna, não reordene linha, não formate número: desenhe o que veio.

- [ ] **Step 4: Rodar e ver passar; commitar**

Run: `npx vitest run tests/size-chart-card.test.ts`
Expected: PASS.

```bash
git add lib/size-chart-card.ts tests/size-chart-card.test.ts
git commit -m "feat(imagens): card da tabela de medidas desenhado por codigo"
```

---

### Task 4: Rota da tabela

**Files:**
- Create: `app/api/products/[id]/size-chart/route.ts`
- Test: `tests/size-chart-route.test.ts`

**Interfaces:**
- Consumes: Tasks 2 e 3, `imageSetOf` (`lib/image-sets.ts`), `uploadImage` (`lib/supabase-storage.ts`), `imageBudget` (`lib/image-budget.ts`).
- Produces:
  - `GET` → `{ ok: true, chart, skeleton }` — a tabela salva (ou `null`) e o esqueleto das variações.
  - `PUT` `{ chart }` ou `{ paste }` → valida, salva em `sizeChart`, desenha, sobe pro Storage e faz upsert do `ProductImage` do slot `tabela-medidas` com `status: "pending_review"`.
  - `DELETE` → limpa `sizeChart` e apaga a linha do slot.

- [ ] **Step 1: Escrever o teste que falha**

Criar `tests/size-chart-route.test.ts` seguindo o padrão de mock de `tests/pricing-simulate-route.test.ts` (mock de `@/lib/session`, `@/lib/project-context`, `@/lib/prisma`) e mockando também `@/lib/supabase-storage` e `@/lib/size-chart-card`. Casos:

```
- PUT em projeto que NAO e roupa -> 422, nada salvo, nada renderizado
- PUT com tabela invalida (linha com numero de valores diferente das colunas) -> 400 com a mensagem da validacao, nada salvo
- PUT valido -> salva sizeChart, chama o renderizador, sobe a imagem e faz upsert do ProductImage no slot "tabela-medidas" com status pending_review
- PUT com { paste } colado do Excel -> mesmo resultado do caso valido
- DELETE -> limpa o campo e apaga a linha do slot
- sem sessao -> 401; produto de outro projeto sem acesso -> 403
```

Escreva as asserções olhando as chamadas dos mocks (`toHaveBeenCalledWith`), não só o status.

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/size-chart-route.test.ts`
Expected: FAIL — a rota não existe.

- [ ] **Step 3: Implementar a rota**

Regras:
- Autenticação/acesso no mesmo padrão de `app/api/products/[id]/extra-images/route.ts` (`getSessionUser` + `ensureProjectAccess`).
- **Gate do conjunto**: carregue o projeto com `imageSet` e `owner: { select: { clientAccountId: true } }` e recuse com 422 quando `imageSetOf(projeto) !== "roupa"`, com mensagem em pt-BR explicando que a tabela só existe em projeto de roupa.
- `PUT` aceita `{ chart }` já estruturado ou `{ paste }` (texto colado) — neste caso converta com `sizeChartFromPaste`.
- Valide com `validateSizeChart` **antes** de gravar; erro devolve 400 e não grava nada.
- Caminho no Storage no mesmo formato dos outros: `${projectId}/${productId}/tabela-medidas-${Date.now()}.png`.
- O `ProductImage` é upsert por `productReviewId_slot`, com `status: "pending_review"` — a arte passa pela mesma revisão humana das outras.

- [ ] **Step 4: Rodar e ver passar; commitar**

Run: `npx vitest run tests/size-chart-route.test.ts && npx tsc --noEmit`

```bash
git add "app/api/products/[id]/size-chart/route.ts" tests/size-chart-route.test.ts
git commit -m "feat(imagens): rota da tabela de medidas"
```

---

### Task 5: Tela

**Files:**
- Create: `components/SizeChartPanel.tsx`
- Modify: `components/ProductImagesPanel.tsx`
- Modify: `app/products/[id]/page.tsx` (passar o conjunto do projeto e a tabela salva)

**Interfaces:**
- Consumes: a rota da Task 4.
- Produces: nada para tarefas seguintes.

- [ ] **Step 1: Painel da tabela**

Criar `components/SizeChartPanel.tsx`, que só é renderizado quando o conjunto do projeto é `roupa`:

- grade editável: uma linha por tamanho, colunas com rótulo editável, célula de texto livre;
- quando não há tabela salva, começa do **esqueleto** que a rota devolve (linhas já com os tamanhos das variações) e mostra um aviso quando o esqueleto veio vazio, explicando que dá para adicionar linhas na mão;
- botão "Colar do Excel" que abre uma caixa de texto e manda `{ paste }`;
- botão "Gerar tabela" (PUT) e "Remover tabela" (DELETE), com estado de carregando e mensagem de erro;
- cores só via CSS custom properties, com `style={{}}` inline.

- [ ] **Step 2: Renderizar o slot novo**

Em `components/ProductImagesPanel.tsx`, renderizar o slot `tabela-medidas` quando existir imagem dele, com **Aprovar / Rejeitar** reaproveitando o `RejectReasonBox` que já está no arquivo. No texto do slot, deixe claro que rejeitar aqui significa corrigir os números e gerar de novo — não existe "refazer diferente", porque a arte é determinística.

Não mexa na contagem `0/4 aprovadas` nem em `ALL_SLOTS`.

- [ ] **Step 3: Verificar**

Run: `npx tsc --noEmit && npx vitest run`

- [ ] **Step 4: Commit**

```bash
git add components/SizeChartPanel.tsx components/ProductImagesPanel.tsx "app/products/[id]/page.tsx"
git commit -m "feat(imagens): tela da tabela de medidas na aba de imagens"
```

---

### Task 6: Novidade e changelog

**Files:**
- Modify: `lib/patch-notes.ts`, `HANDOFF.md`

- [ ] **Step 1: Novidade**

Entrada nova no TOPO de `PATCH_NOTES`, com `date: "2026-08-28"`, explicando ao operador: em projeto de roupa dá para preencher a tabela de medidas (as linhas já vêm com os tamanhos das variações, e dá para colar do Excel), e o sistema desenha a imagem na hora, de graça, com os números exatos que ele digitou. Quem já tem a imagem da tabela pronta continua podendo usá-la em "Minhas fotos extras".

- [ ] **Step 2: HANDOFF**

Entrada de sessão registrando: o campo `sizeChart`, o slot `tabela-medidas` fora de `ALL_SLOTS` (por isso não mexe em "produto pronto" nem no portão de exportação), o motor `codigo`, e que a **migration `20260828120000_product_size_chart` precisa ser aplicada com `npx prisma migrate deploy` ANTES de publicar a imagem nova** — mesmo motivo da Fase 1 (o Prisma emite lista explícita de colunas).

- [ ] **Step 3: Commit**

```bash
git add lib/patch-notes.ts HANDOFF.md
git commit -m "docs: tabela de medidas do conjunto roupa"
```
