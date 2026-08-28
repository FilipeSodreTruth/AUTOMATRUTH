# Conjunto de imagens "roupa" — Fases 2 e 4 (motor por conjunto + prompts)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fazer o conjunto `roupa` mudar de verdade o que é gerado: cada arte passa a ter um motor próprio (robô grátis ou worker pago) definido pelo conjunto do projeto, e as três artes de conteúdo ganham prompts de vestuário.

**Architecture:** O conjunto `roupa` **reusa as mesmas 4 chaves de slot** de hoje (`1-fundo-branco`, `2-especificacoes`, `3-avaliacoes`, `4-ambientada`), então `claim`, contagem de export, lista de produtos e painel de imagens continuam funcionando sem alteração. Muda só (a) qual motor pega qual slot e (b) qual prompt cada slot usa. Um leitor único, `imageSetOf(project)`, é a fronteira: ele devolve `"padrao"` sempre que o projeto for de conta cliente.

**Tech Stack:** Next.js App Router, Prisma/Postgres, vitest, TypeScript, `scripts/image-prompt.mjs` (JS puro, compartilhado entre robô e worker).

## Global Constraints

- **Conta cliente não tem nada desta funcionalidade.** `imageSetOf(project)` devolve `"padrao"` para projeto de conta cliente, ignorando o valor gravado no banco. Nenhum outro caminho pode ler `project.imageSet` direto.
- **Papel ≠ motor.** `IMAGE_ROLES` (`photographic` | `text`) continua decidindo só o **modelo** (`modelForSlot`, envs `OPENAI_IMAGE_MODEL_PHOTO`/`_TEXT`). O conjunto decide o **motor** (`robo` | `pago`). Não fundir os dois conceitos.
- Motor por slot no conjunto `roupa`: `1-fundo-branco` robô, `2-especificacoes` **pago**, `3-avaliacoes` **robô**, `4-ambientada` **pago**. No conjunto `padrao`, exatamente como hoje: 1 e 4 robô, 2 e 3 pago.
- **Fora de escopo, não tocar:** `lib/erp-export-shared.ts`, `maybeConsumeCredit`, `components/products/ProductsWorklist.tsx`, `app/api/images/claim/route.ts`, `lib/product-category-images.ts` e os slots de referência 5/6. Contagem de "produto pronto" é a Fase 3.
- **A tabela de medidas NÃO entra nesta fase.** Sem a condicional da Fase 5, um slot de tabela geraria números inventados em todo produto de roupa.
- pt-BR em UI, mensagens de erro e comentários.
- Rotas devolvem `NextResponse.json({ ok: boolean, ..., error?: "mensagem" })`.
- Nunca rodar comando que escreva no banco: o `.env` local aponta para produção. `npx vitest run` e `npx tsc --noEmit` são seguros.
- Ao final: `npx vitest run` e `npx tsc --noEmit` limpos, com a contagem citada no `HANDOFF.md`.

---

## Estrutura de arquivos

| arquivo | responsabilidade |
|---|---|
| `lib/image-sets.ts` (modificar) | plano de slots por conjunto, motor por slot, e `imageSetOf()` com a guarda de cliente |
| `tests/image-sets.test.ts` (modificar) | testes do plano de slots e da guarda de cliente |
| `app/api/images/pending/route.ts` (modificar) | robô recebe os slots do conjunto e o id do conjunto |
| `tests/images-pending-conjunto.test.ts` (criar) | teste da seleção de slots por conjunto |
| `lib/text-image-eligibility.ts` (modificar) | universo do worker pago vem do conjunto |
| `tests/text-image-eligibility.test.ts` (modificar/criar) | teste do universo por conjunto |
| `scripts/text-image-worker.ts` (modificar) | lê o conjunto do projeto e passa adiante |
| `scripts/image-prompt.mjs` (modificar) | artes do conjunto roupa + seleção por conjunto |
| `tests/image-prompt-roupa.test.ts` (criar) | teste de seleção da arte por conjunto |
| `HANDOFF.md`, `docs/superpowers/**` (modificar/criar) | fechar a lacuna de documentação |

---

### Task 1: Plano de slots por conjunto e a guarda de cliente

**Files:**
- Modify: `lib/image-sets.ts`
- Test: `tests/image-sets.test.ts`

**Interfaces:**
- Consumes: `ImageSetId`, `parseImageSet` (já existem).
- Produces:
  - `type SlotEngine = "robo" | "pago"`
  - `type ImageSetSlot = { key: string; engine: SlotEngine }`
  - `slotsOf(setId: ImageSetId): ImageSetSlot[]` — na ordem canônica.
  - `enginesOf(setId: ImageSetId, engine: SlotEngine): string[]` — as chaves daquele motor.
  - `imageSetOf(project: { imageSet?: string | null; owner?: { clientAccountId?: string | null } | null } | null | undefined): ImageSetId` — `"padrao"` para projeto nulo, valor inválido **ou projeto de conta cliente**.

- [ ] **Step 1: Escrever os testes que falham**

Acrescentar ao fim de `tests/image-sets.test.ts`:

```ts
import { enginesOf, imageSetOf, slotsOf } from "@/lib/image-sets";

describe("slotsOf", () => {
  it("conjunto padrao mantem a divisao de hoje: 1 e 4 no robo, 2 e 3 no pago", () => {
    expect(slotsOf("padrao")).toEqual([
      { key: "1-fundo-branco", engine: "robo" },
      { key: "2-especificacoes", engine: "pago" },
      { key: "3-avaliacoes", engine: "pago" },
      { key: "4-ambientada", engine: "robo" }
    ]);
  });

  it("conjunto roupa inverte prova social e cena de uso", () => {
    expect(slotsOf("roupa")).toEqual([
      { key: "1-fundo-branco", engine: "robo" },
      { key: "2-especificacoes", engine: "pago" },
      { key: "3-avaliacoes", engine: "robo" },
      { key: "4-ambientada", engine: "pago" }
    ]);
  });

  it("os dois conjuntos usam as MESMAS chaves - contagem e export nao mudam", () => {
    expect(slotsOf("roupa").map((s) => s.key)).toEqual(slotsOf("padrao").map((s) => s.key));
  });
});

describe("enginesOf", () => {
  it("separa por motor", () => {
    expect(enginesOf("roupa", "pago")).toEqual(["2-especificacoes", "4-ambientada"]);
    expect(enginesOf("roupa", "robo")).toEqual(["1-fundo-branco", "3-avaliacoes"]);
    expect(enginesOf("padrao", "pago")).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });
});

describe("imageSetOf", () => {
  it("le o conjunto do projeto interno", () => {
    expect(imageSetOf({ imageSet: "roupa", owner: { clientAccountId: null } })).toBe("roupa");
  });

  it("conta CLIENTE nunca recebe conjunto novo, mesmo com roupa gravado no banco", () => {
    expect(imageSetOf({ imageSet: "roupa", owner: { clientAccountId: "acc1" } })).toBe("padrao");
  });

  it("cai em padrao com projeto nulo, sem owner ou com valor invalido", () => {
    expect(imageSetOf(null)).toBe("padrao");
    expect(imageSetOf(undefined)).toBe("padrao");
    expect(imageSetOf({ imageSet: "moveis", owner: null })).toBe("padrao");
    expect(imageSetOf({ imageSet: null, owner: null })).toBe("padrao");
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/image-sets.test.ts`
Expected: FAIL — `slotsOf`, `enginesOf` e `imageSetOf` não existem.

- [ ] **Step 3: Implementar**

Acrescentar ao fim de `lib/image-sets.ts`:

```ts
// Motor que gera cada arte. "robo" = Codex no PC do operador (R$0); "pago" =
// worker do servidor com a chave da OpenAI.
//
// ATENCAO: motor NAO e a mesma coisa que papel. IMAGE_ROLES (photographic/text,
// lib/image-roles.ts) continua decidindo o MODELO usado na chamada paga; o
// conjunto decide QUEM gera. No conjunto roupa a prova social vai pro robo e a
// cena de uso vai pro pago - o inverso de hoje - sem mudar o papel de nenhuma.
export type SlotEngine = "robo" | "pago";
export type ImageSetSlot = { key: string; engine: SlotEngine };

// Os dois conjuntos usam as MESMAS chaves de slot de proposito: assim claim,
// contagem de export, lista de produtos e painel de imagens seguem funcionando
// sem alteracao. O que muda e o motor (aqui) e o prompt (scripts/image-prompt.mjs).
const SLOTS_POR_CONJUNTO: Record<ImageSetId, ImageSetSlot[]> = {
  padrao: [
    { key: "1-fundo-branco", engine: "robo" },
    { key: "2-especificacoes", engine: "pago" },
    { key: "3-avaliacoes", engine: "pago" },
    { key: "4-ambientada", engine: "robo" }
  ],
  roupa: [
    { key: "1-fundo-branco", engine: "robo" },
    { key: "2-especificacoes", engine: "pago" },
    { key: "3-avaliacoes", engine: "robo" },
    { key: "4-ambientada", engine: "pago" }
  ]
};

export function slotsOf(setId: ImageSetId): ImageSetSlot[] {
  return SLOTS_POR_CONJUNTO[setId];
}

export function enginesOf(setId: ImageSetId, engine: SlotEngine): string[] {
  return slotsOf(setId).filter((slot) => slot.engine === engine).map((slot) => slot.key);
}

// LEITOR UNICO do conjunto de um projeto. Ninguem le project.imageSet direto.
//
// Regra do dono: conta CLIENTE nao tem nada desta funcionalidade. Mesmo que
// alguem marque "roupa" num projeto de cliente por engano ou por script, ele
// recebe o conjunto padrao - o fluxo do cliente (que ja gera as 4 no worker
// pago, ver pendingWorkerSlots) continua exatamente como esta hoje.
export function imageSetOf(
  project: { imageSet?: string | null; owner?: { clientAccountId?: string | null } | null } | null | undefined
): ImageSetId {
  if (!project) return "padrao";
  if (project.owner?.clientAccountId) return "padrao";
  return parseImageSet(project.imageSet) ?? "padrao";
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/image-sets.test.ts`
Expected: PASS (todos, incluindo os 4 testes originais do parser).

- [ ] **Step 5: Commit**

```bash
git add lib/image-sets.ts tests/image-sets.test.ts
git commit -m "feat(imagens): plano de slots por conjunto e guarda de conta cliente"
```

---

### Task 2: Robô recebe os slots do conjunto

**Files:**
- Modify: `app/api/images/pending/route.ts`
- Test: `tests/images-pending-conjunto.test.ts`

**Interfaces:**
- Consumes: `imageSetOf`, `enginesOf` da Task 1.
- Produces: a resposta de `/api/images/pending` passa a trazer `imageSet` no topo (o id do conjunto daquele projeto), e `slots` de cada produto limitado às chaves de motor `robo` do conjunto.

**Contexto que o brief não tem:** esta rota já recusa projeto de conta cliente com 403 antes de qualquer coisa (`"Projetos de contas cliente geram as 4 fotos no servidor - o robô local não se aplica."`). A guarda de `imageSetOf` é a segunda camada, não a primeira.

- [ ] **Step 1: Escrever o teste que falha**

Criar `tests/images-pending-conjunto.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { enginesOf, imageSetOf } from "@/lib/image-sets";

// A rota /api/images/pending monta os slots faltantes cruzando o que ja existe
// no produto com o universo do conjunto. Este teste fixa a REGRA de universo,
// que e o que a Fase 2 muda; o resto da rota (portoes, stale, referencias) ja
// tem cobertura propria.
describe("universo de slots do robo por conjunto", () => {
  it("projeto padrao: robo gera fundo branco e ambientada", () => {
    const conjunto = imageSetOf({ imageSet: "padrao", owner: { clientAccountId: null } });
    expect(enginesOf(conjunto, "robo")).toEqual(["1-fundo-branco", "4-ambientada"]);
  });

  it("projeto roupa: robo gera fundo branco e prova social; a ambientada vira paga", () => {
    const conjunto = imageSetOf({ imageSet: "roupa", owner: { clientAccountId: null } });
    expect(enginesOf(conjunto, "robo")).toEqual(["1-fundo-branco", "3-avaliacoes"]);
    expect(enginesOf(conjunto, "robo")).not.toContain("4-ambientada");
  });

  it("projeto de conta cliente marcado como roupa cai no universo padrao", () => {
    const conjunto = imageSetOf({ imageSet: "roupa", owner: { clientAccountId: "acc1" } });
    expect(enginesOf(conjunto, "robo")).toEqual(["1-fundo-branco", "4-ambientada"]);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/images-pending-conjunto.test.ts`
Expected: PASS já nesta etapa se a Task 1 estiver feita — este arquivo fixa a regra de universo. Se falhar, a Task 1 está incompleta; conserte-a antes de seguir.

- [ ] **Step 3: Usar o conjunto na rota**

Em `app/api/images/pending/route.ts`:

1. Adicionar ao import de `@/lib/image-sets` (ou criar o import):

```ts
import { enginesOf, imageSetOf } from "@/lib/image-sets";
```

2. Depois da checagem que recusa conta cliente e antes do `findMany` dos produtos, carregar o projeto e resolver o conjunto:

```ts
  // Conjunto de imagens do projeto decide QUAIS slots o robo pega. Conta cliente
  // ja foi recusada acima; imageSetOf e a segunda camada da mesma regra.
  const projeto = await prisma.project.findUnique({
    where: { id: payload.projectId },
    select: { imageSet: true, owner: { select: { clientAccountId: true } } }
  });
  const conjunto = imageSetOf(projeto);
  const slotsDoRobo = new Set(enginesOf(conjunto, "robo"));
```

3. Trocar a linha que monta `missingSlots` para cruzar com o universo do conjunto:

```ts
    const missingSlots = ALL_SLOTS.filter((s) => !blocked.has(s) && allowedSlots.has(s) && slotsDoRobo.has(s));
```

4. Incluir `imageSet: conjunto` no objeto que a rota devolve, ao lado de `pending`, para o robô saber qual prompt usar (a Task 4 consome isso).

- [ ] **Step 4: Verificar**

Run: `npx vitest run tests/images-pending-conjunto.test.ts && npx tsc --noEmit`
Expected: PASS e sem erro de tipo.

- [ ] **Step 5: Commit**

```bash
git add app/api/images/pending/route.ts tests/images-pending-conjunto.test.ts
git commit -m "feat(imagens): robo pega os slots do conjunto do projeto"
```

---

### Task 3: Worker pago pega os slots do conjunto

**Files:**
- Modify: `lib/text-image-eligibility.ts` (função `pendingWorkerSlots`)
- Modify: `scripts/text-image-worker.ts` (chamada de `pendingWorkerSlots` e o `select` do projeto)
- Test: `tests/text-image-eligibility.test.ts` (criar se não existir)

**Interfaces:**
- Consumes: `enginesOf`, `imageSetOf` da Task 1.
- Produces: `pendingWorkerSlots(images, now, { allSlots?, imageSet?, staleMs? })` — quando `imageSet` vem, o universo são as chaves de motor `pago` daquele conjunto.

- [ ] **Step 1: Escrever o teste que falha**

Criar (ou acrescentar a) `tests/text-image-eligibility.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { pendingWorkerSlots } from "@/lib/text-image-eligibility";

const agora = Date.now();
const semImagens: Array<{ slot: string; status: string; updatedAt: Date }> = [];

describe("pendingWorkerSlots com conjunto", () => {
  it("sem conjunto informado, mantem o comportamento historico (so os cards de texto)", () => {
    expect(pendingWorkerSlots(semImagens, agora)).toEqual(["2-especificacoes", "3-avaliacoes"]);
  });

  it("conjunto roupa: o worker pago pega especificacoes e ambientada", () => {
    expect(pendingWorkerSlots(semImagens, agora, { imageSet: "roupa" })).toEqual([
      "2-especificacoes",
      "4-ambientada"
    ]);
  });

  it("conta cliente (allSlots) continua levando as 4, mesmo com conjunto informado", () => {
    expect(pendingWorkerSlots(semImagens, agora, { allSlots: true, imageSet: "roupa" })).toEqual([
      "1-fundo-branco",
      "2-especificacoes",
      "3-avaliacoes",
      "4-ambientada"
    ]);
  });

  it("slot ja aprovado nao volta a faltar", () => {
    const imagens = [{ slot: "2-especificacoes", status: "approved", updatedAt: new Date(agora) }];
    expect(pendingWorkerSlots(imagens, agora, { imageSet: "roupa" })).toEqual(["4-ambientada"]);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/text-image-eligibility.test.ts`
Expected: FAIL — a opção `imageSet` não existe.

- [ ] **Step 3: Implementar em `lib/text-image-eligibility.ts`**

Adicionar o import:

```ts
import { enginesOf, type ImageSetId } from "@/lib/image-sets";
```

E trocar a assinatura e a linha do universo de `pendingWorkerSlots`:

```ts
export function pendingWorkerSlots(
  images: ImageRow[],
  now: number,
  opts: { allSlots?: boolean; imageSet?: ImageSetId; staleMs?: number } = {}
): string[] {
  const staleMs = opts.staleMs ?? DEFAULT_STALE_MS;
  // Conta cliente (allSlots) leva as 4 no pago, como hoje - conjunto nao se
  // aplica a ela. Sem conjunto informado, mantem o comportamento historico.
  const universe: readonly string[] = opts.allSlots
    ? ALL_SLOTS
    : opts.imageSet
      ? enginesOf(opts.imageSet, "pago")
      : TEXT_SLOTS;
```

O resto do corpo fica igual.

- [ ] **Step 4: Passar o conjunto no worker**

Em `scripts/text-image-worker.ts`:

1. Adicionar ao import de libs:

```ts
import { imageSetOf } from "../lib/image-sets";
```

2. No `select` do projeto dentro do `findMany` de produtos (o que já traz `name`, `ownerId`, `erp`, `owner`), acrescentar `imageSet: true`.

3. Na chamada de `pendingWorkerSlots`, passar o conjunto do projeto daquele produto, mantendo `allSlots` como está. O conjunto vem de `imageSetOf(p.project)`.

4. Fazer o mesmo no filtro da FASE 1 (`scan`/`filter`) se ele também chamar `pendingWorkerSlots` — o universo tem que bater nos dois lugares, senão o produto entra na fila e depois não acha slot para gerar.

- [ ] **Step 5: Verificar**

Run: `npx vitest run tests/text-image-eligibility.test.ts && npx tsc --noEmit`
Expected: PASS e sem erro de tipo.

- [ ] **Step 6: Commit**

```bash
git add lib/text-image-eligibility.ts scripts/text-image-worker.ts tests/text-image-eligibility.test.ts
git commit -m "feat(imagens): worker pago pega os slots do conjunto do projeto"
```

---

### Task 4: Prompts das artes de roupa

**Files:**
- Modify: `scripts/image-prompt.mjs`
- Test: `tests/image-prompt-roupa.test.ts`

**Interfaces:**
- Consumes: nada das tasks anteriores (é JS puro, sem import de `lib/`).
- Produces: `imageSetFor(setId)` — devolve o array de artes daquele conjunto (`IMAGE_SET` continua sendo o do `padrao`). `buildPrompt` continua recebendo o objeto da arte, sem mudança de assinatura.

**Contexto:** os prompts abaixo foram testados de verdade em 2026-08-28 contra uma peça real (pijama), gerando duas artes aprovadas pelo dono. Use o texto como está.

- [ ] **Step 1: Escrever o teste que falha**

Criar `tests/image-prompt-roupa.test.ts`:

```ts
import { describe, expect, it } from "vitest";
// @ts-expect-error -- .mjs sem tipos, mesmo padrao do worker
import { IMAGE_SET, imageSetFor } from "../scripts/image-prompt.mjs";

describe("imageSetFor", () => {
  it("padrao devolve o conjunto historico", () => {
    expect(imageSetFor("padrao")).toBe(IMAGE_SET);
  });

  it("roupa usa as mesmas 4 chaves, na mesma ordem", () => {
    expect(imageSetFor("roupa").map((i: { key: string }) => i.key)).toEqual(
      IMAGE_SET.map((i: { key: string }) => i.key)
    );
  });

  it("roupa troca o objetivo das artes de conteudo", () => {
    const roupa = imageSetFor("roupa");
    const padrao = imageSetFor("padrao");
    const chave = (set: Array<{ key: string; objective: string }>, k: string) =>
      set.find((i) => i.key === k)!.objective;

    expect(chave(roupa, "2-especificacoes")).not.toBe(chave(padrao, "2-especificacoes"));
    expect(chave(roupa, "2-especificacoes")).toMatch(/seta/i);
    expect(chave(roupa, "4-ambientada")).toMatch(/cena/i);
  });

  it("conjunto desconhecido cai no padrao", () => {
    expect(imageSetFor("moveis")).toBe(IMAGE_SET);
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/image-prompt-roupa.test.ts`
Expected: FAIL — `imageSetFor` não é exportado.

- [ ] **Step 3: Implementar em `scripts/image-prompt.mjs`**

Depois da declaração de `IMAGE_SET`, acrescentar o conjunto de roupa e o seletor:

```js
// ===========================================================================
// Conjunto ROUPA: mesmas 4 chaves do conjunto padrao, artes diferentes.
// As regras aqui vieram de dois testes reais contra uma peca de vestuario
// (2026-08-28): o que faz a arte funcionar e ancorar a seta numa parte REAL da
// peca e nunca escrever atributo que nao se enxerga na foto.
// ===========================================================================
const REGRA_DADO_ROUPA = [
  "REGRA DE DADO (a mais importante): atributo que se ENXERGA na foto (gola, manga, botao, cor, comprimento, barra) pode ser escrito.",
  "Atributo que NAO se enxerga - composicao do tecido, gramatura, medida em cm, quantidade de clientes, nota de avaliacao - so entra se estiver na descricao do produto.",
  "Sem esse dado, o rotulo simplesmente nao existe: NAO invente um pra preencher espaco.",
].join(" ");

const IMAGE_SET_ROUPA = IMAGE_SET.map((img) => {
  if (img.key === "2-especificacoes") {
    return {
      ...img,
      label: "Infografico de callouts (roupa)",
      objective: [
        "Infografico de e-commerce de moda. Fundo cinza muito claro, liso.",
        "Faixa preta no topo, largura toda, com o nome do produto em maiusculas brancas e uma linha menor com o tipo da peca.",
        "Modelo em pe vestindo a peca, centralizada, ocupando ~55% da largura, sorrindo, olhando pra camera, luz de estudio suave.",
        "De 4 a 6 callouts ao redor: cada um uma seta preta fina e curva apontando EXATAMENTE para a parte citada da peca, com o rotulo em maiusculas pretas, negrito, fora da silhueta.",
        "Cada seta ancora numa parte REAL e visivel: gola, abotoamento, barra da manga, tecido do tronco, barra da peca de baixo.",
        "Rodape: faixa branca arredondada com 4 icones em contorno preto lado a lado, cada um com rotulo curto em maiusculas embaixo.",
        REGRA_DADO_ROUPA,
      ].join(" "),
    };
  }
  if (img.key === "3-avaliacoes") {
    return {
      ...img,
      label: "Prova social (roupa)",
      objective: [
        "Prova social de moda: cards de avaliacao empilhados a esquerda e a modelo vestindo a peca a direita, em ambiente domestico claro e desfocado.",
        "De 3 a 4 cards brancos arredondados, cada um com estrelas, um titulo curto em negrito e uma frase de uma linha sobre caimento, conforto ou tecido.",
        "PROIBIDO selo de 'compra verificada', numero de clientes, porcentagem de satisfacao ou qualquer outro numero que afirme fato verificavel.",
        REGRA_DADO_ROUPA,
      ].join(" "),
    };
  }
  if (img.key === "4-ambientada") {
    return {
      ...img,
      label: "Grade de cenas de uso (roupa)",
      objective: [
        "Grade de cenas de uso da peca, em quadro unico.",
        "O NUMERO DE CENAS vem dos usos que a descricao do produto sustenta - nao e fixo. Com 2 usos, 2 cenas; com 3, 3; no maximo 5.",
        "NUNCA preencha o grid com um uso que a descricao nao sustenta: pijama nao vai pra academia, roupa de dormir nao vai pra trilha.",
        "Cada cena: a mesma peca vestida, num ambiente coerente com aquele uso, com um rotulo curto em pilula preta no canto superior e uma legenda de uma linha embaixo.",
        "Rodape: faixa branca arredondada com 4 icones em contorno e rotulos curtos.",
        REGRA_DADO_ROUPA,
      ].join(" "),
    };
  }
  return img;
});

const CONJUNTOS = { padrao: IMAGE_SET, roupa: IMAGE_SET_ROUPA };

// Artes de um conjunto. Conjunto desconhecido cai no padrao - nunca deixa o
// robo/worker sem prompt.
export function imageSetFor(setId) {
  return CONJUNTOS[setId] || IMAGE_SET;
}
```

Acrescentar `imageSetFor` à lista de exports reexportada em `scripts/codex-image-lib.mjs` (linha do `export { IMAGE_SET, buildPrompt, ... }`).

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/image-prompt-roupa.test.ts`
Expected: PASS (4 testes).

- [ ] **Step 5: Usar o conjunto certo em quem gera**

Em `scripts/text-image-worker.ts`, onde hoje faz `(IMAGE_SET as any[]).find((i: any) => i.key === slot)`, trocar por `imageSetFor(conjuntoDoProduto)` — o conjunto vem de `imageSetOf(product.project)`, o mesmo da Task 3.

Em `scripts/watch-local-refs-and-generate.ts` e no robô (`scripts/codex-image-robot.mjs`), usar `imageSetFor` com o `imageSet` que `/api/images/pending` passou a devolver (Task 2). Onde o conjunto não estiver disponível, `imageSetFor(undefined)` já cai no padrão — comportamento de hoje.

- [ ] **Step 6: Verificar**

Run: `npx tsc --noEmit && npx vitest run`
Expected: sem erro de tipo; suíte inteira passando.

- [ ] **Step 7: Commit**

```bash
git add scripts/image-prompt.mjs scripts/codex-image-lib.mjs scripts/text-image-worker.ts scripts/watch-local-refs-and-generate.ts tests/image-prompt-roupa.test.ts
git commit -m "feat(imagens): artes do conjunto roupa nos prompts"
```

---

### Task 5: Fechar a lacuna de documentação

**Files:**
- Create: `docs/superpowers/specs/2026-08-28-conjunto-de-imagens-roupa-design.md` (já existe fora do git, precisa entrar)
- Create: `docs/superpowers/plans/2026-08-28-conjunto-de-imagens-roupa.md` e este arquivo
- Modify: `HANDOFF.md`

**Interfaces:** nenhuma.

**Contexto:** a entrada de 2026-08-28 já no `HANDOFF.md` cita o arquivo do plano, que hoje não existe no repositório — é uma referência quebrada. Além disso, os PRs #24, #25 e #26 não têm entrada de sessão.

- [ ] **Step 1: Commitar spec e planos**

Os arquivos já estão no diretório de trabalho (não rastreados). Adicione-os ao git como estão, sem reescrever conteúdo.

```bash
git add docs/superpowers/specs/2026-08-28-conjunto-de-imagens-roupa-design.md \
        docs/superpowers/plans/2026-08-28-conjunto-de-imagens-roupa.md \
        docs/superpowers/plans/2026-08-28-conjunto-roupa-fase-2.md
git commit -m "docs(spec): conjunto de imagens de roupa - desenho e planos"
```

- [ ] **Step 2: Entradas faltantes no HANDOFF**

No `HANDOFF.md`, acrescentar uma seção de sessão datada 2026-08-27 cobrindo, em prosa curta, cada um destes três, no formato das entradas existentes:

1. **Simular anúncio sem custo** (PR #24): `/api/pricing/results/[id]/simulate` deixou de exigir custo — comissão, frete e taxas do ML não dependem dele; sem custo, `netProfit`/`netMarginPercent` voltam nulos e o painel mostra a cotação com Lucro/Margem em branco. Inclui os detalhes técnicos mais compactos em `ProductSheetDataPanel`.
2. **Cor de destaque travada por projeto** (PR #25): `lib/card-accent-fixo.ts` mapeia `projectId → hex`, hoje só São Miguel (`cmt8zh3gu02k1i6r3582fqn1x` → `#02327C`), aplicada pelo worker apenas nos slots de texto, na hora de gerar — o brief salvo em `imageArtDirection` não é reescrito. Registrar que **não** houve entrada em `patch-notes` de propósito (é configuração de um cliente só).
3. **Fotos extras e revisão das imagens por referência** (PR #26): uploader com arrastar/colar link em "Minhas fotos extras", e Aprovar/Rejeitar/mini-prompt nos slots 5/6 nos dois modos (categoria e foto manual), que antes geravam e ficavam sem saída.

Acrescentar também uma linha de operação: em 2026-08-27 a precificação do projeto Casa Polidor (`cmsg5b5qx00d46uuy419ltdlw`) foi apagada a pedido do dono — 2 rodadas, 75 resultados em cascade, e os agregados `mlSuggestedPrice`/`mlCompetitorAverage`/`mlShippingCost`/`mlFeePercent`/`mlPricedAt` zerados em 75 produtos.

- [ ] **Step 3: Commit**

```bash
git add HANDOFF.md
git commit -m "docs(handoff): sessoes de 2026-08-27 e reset de precificacao"
```
