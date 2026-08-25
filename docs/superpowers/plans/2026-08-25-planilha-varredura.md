# Planilha da varredura — plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A varredura passa a calcular os quatro cenários de anúncio por produto, e um botão baixa a rodada inteira em CSV com preço-alvo e veredito de cada cenário, o top 3 do mercado e o motivo de quem ficou sem veredito.

**Architecture:** `evaluateCompetitiveness` troca a cotação única por quatro em paralelo sobre a mesma faixa de mercado; a rota de competitividade grava os quatro em `SourcingBatch.competitivenessJson`; uma função pura converte esse JSON em CSV e uma rota fina o entrega. Nenhuma cotação nova acontece no download.

**Tech Stack:** Next.js App Router, TypeScript, Prisma/Postgres, vitest.

## Global Constraints

- Spec: `docs/superpowers/specs/2026-08-25-planilha-varredura-design.md`.
- pt-BR em UI, mensagens de erro e comentários de código.
- Cores só via CSS custom properties de `app/globals.css`, aplicadas com `style={{}}`. Nunca cor Tailwind hardcoded.
- CSV: delimitador `;`, quebra `\r\n`, BOM UTF-8 na rota, decimal com vírgula — padrão já usado em `lib/sheet-csv.ts` e `app/api/products/sheet-export/route.ts`.
- Rotas devolvem `NextResponse.json({ ok, ..., error? })` com status condizente; as de download devolvem `Response` com `content-type`/`content-disposition`, como `sheet-export`.
- Acesso: interno com acesso ao projeto (`isCliente` barra), rodada é do PROJETO — nunca filtrar por `userId`.
- Nenhum novo pacote npm.
- Verificação por tarefa: `npx tsc --noEmit` e `npx vitest run <arquivo>`. Antes do PR: `npm test` completo.

## Antes de começar: worktree

A branch local `feat/competitividade-cenarios` está obsoleta (seus commits entraram no `main` pelo squash do PR #16) e a árvore principal tem ~47 arquivos soltos de outras frentes. **Não trabalhe nela.**

```bash
cd /Users/filipesodredasilva/Documents/API-MercadoLivre
git fetch origin
git worktree add -b feat/planilha-varredura ../wt-planilha-varredura origin/main
cd ../wt-planilha-varredura
npm install
```

Todas as tarefas rodam dentro de `../wt-planilha-varredura`.

## Estrutura de arquivos

| arquivo | responsabilidade |
| --- | --- |
| `lib/opportunities/competitiveness.ts` (modificar) | orquestra faixa de mercado + dimensão + **quatro** cotações e emite os vereditos |
| `app/api/opportunities/studies/[id]/competitiveness/route.ts` (modificar) | transmite e grava os quatro cenários por produto |
| `lib/opportunities/scan-export-csv.ts` (criar) | função pura: JSON gravado → texto CSV |
| `app/api/opportunities/studies/[id]/competitiveness/planilha/route.ts` (criar) | lê o JSON gravado, devolve o CSV como download |
| `components/opportunities/CompetitivenessPanel.tsx` (modificar) | botão de download e o aviso de cenário substituído |
| `tests/competitiveness.test.ts` (modificar) | trava o comportamento dos quatro cenários |
| `tests/scan-export-csv.test.ts` (criar) | trava o formato do CSV |

---

### Task 1: Quatro cenários no motor de competitividade

**Files:**
- Modify: `lib/opportunities/competitiveness.ts`
- Test: `tests/competitiveness.test.ts`

**Interfaces:**
- Consumes: `calculateMlPricingScenario` (`lib/ml-pricing-scenarios`), `marketBand`, `priceVerdict`, `ensureDimensionForCategory` — todos já usados no arquivo.
- Produces: `CENARIOS`, `ChaveCenario`, `CenarioAvaliado`, e os campos `cenarios` e `cenarioUsado` em `CompetitivenessResult`.

**Contexto:** hoje o arquivo roda **uma** cotação (Clássico, comprador paga) e, se o ML exigir frete grátis naquele preço, refaz a cotação com frete grátis e marca `freteGratisObrigatorio`. Esse retry existia porque só havia uma coluna pra mostrar um número. Com os quatro cenários calculados, o retry vira redundante: o cenário com frete grátis já está lá.

**Desvio consciente da spec:** a spec diz que `freteGratisObrigatorio` "some". Ele some como *retry*, mas a tela ainda precisa saber que está mostrando um cenário que não é o base. No lugar do booleano entra `cenarioUsado: ChaveCenario | null`, que diz qual cenário alimentou `verdict`/`precoAlvo`. Mesmo comportamento na tela, dado mais honesto.

- [ ] **Step 1: Escrever os testes que falham**

Adicione ao final de `tests/competitiveness.test.ts` (o arquivo já mocka `calculateMlPricingScenario` e `ensureDimensionForCategory`; `BASE` e `MERCADO` já existem lá):

```ts
describe("quatro cenarios de anuncio", () => {
  it("cota os quatro cenarios sobre a mesma faixa de mercado", async () => {
    const r = await evaluateCompetitiveness(BASE);
    expect(calculateMlPricingScenario).toHaveBeenCalledTimes(4);
    expect(Object.keys(r.cenarios)).toEqual([
      "classico_comprador", "classico_gratis", "premium_comprador", "premium_gratis"
    ]);
    // Mesma faixa nos quatro: o mercado nao muda com a modalidade do anuncio.
    for (const chave of Object.keys(r.cenarios) as Array<keyof typeof r.cenarios>) {
      expect(r.cenarios[chave].precoAlvo).toBe(40);
      expect(r.cenarios[chave].veredito).toBe("competitivo");
    }
  });

  it("preco-alvo e veredito do topo vem do cenario base", async () => {
    const r = await evaluateCompetitiveness(BASE);
    expect(r.cenarioUsado).toBe("classico_comprador");
    expect(r.verdict?.targetPrice).toBe(40);
    expect(r.blockedBy).toBeNull();
  });

  it("frete gratis obrigatorio: o cenario base fica vazio e o topo cai no com frete gratis", async () => {
    // O ML so aceita frete gratis acima do piso: os cenarios "comprador paga"
    // voltam sem cotacao, os "frete gratis" cotam normalmente.
    calculateMlPricingScenario.mockImplementation(async (input: { buyerFreeShipping: boolean }) =>
      input.buyerFreeShipping
        ? { suggestedPrice: 50, quoteConfidence: "official", missingContext: null }
        : { suggestedPrice: null, quoteConfidence: "unavailable", missingContext: "frete grátis obrigatório para o preço e contexto informados" }
    );

    const r = await evaluateCompetitiveness(BASE);
    expect(r.cenarios.classico_comprador.precoAlvo).toBeNull();
    expect(r.cenarios.classico_comprador.indisponivelPor).toContain("frete grátis obrigatório");
    expect(r.cenarios.classico_gratis.precoAlvo).toBe(50);
    expect(r.cenarioUsado).toBe("classico_gratis");
    expect(r.blockedBy).toBeNull();
    expect(r.verdict?.targetPrice).toBe(50);
  });

  it("sem cotacao em nenhum cenario, fica sem veredito com o motivo do base", async () => {
    calculateMlPricingScenario.mockResolvedValue({
      suggestedPrice: null, quoteConfidence: "unavailable", missingContext: "dimensões do produto ausentes"
    });
    const r = await evaluateCompetitiveness(BASE);
    expect(r.blockedBy).toBe("cotacao_indisponivel");
    expect(r.detalheBloqueio).toBe("dimensões do produto ausentes");
    expect(r.cenarioUsado).toBeNull();
    expect(r.verdict).toBeNull();
  });

  it("bloqueio anterior a cotacao devolve os quatro cenarios vazios, sem gastar cotacao", async () => {
    const r = await evaluateCompetitiveness({ ...BASE, cost: null });
    expect(r.blockedBy).toBe("custo_ausente");
    expect(r.cenarios.premium_gratis).toEqual({
      precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null
    });
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/competitiveness.test.ts`
Expected: FAIL — `r.cenarios` é `undefined`.

- [ ] **Step 3: Implementar**

Em `lib/opportunities/competitiveness.ts`, importe o tipo do veredito junto do que já vem de `./price-verdict`:

```ts
import { priceVerdict, type PriceVerdict, type VerdictTier } from "./price-verdict";
```

Acima de `CompetitivenessInput`, declare os cenários:

```ts
// Os quatro cenarios de anuncio do Mercado Livre. Rodam em PARALELO sobre a
// mesma faixa de mercado - a faixa nao depende da modalidade, so do que o robo
// capturou. Medido em 2026-08-25: 19s por produto para os quatro, contra ~15s
// para um. O gargalo e a convergencia do preco, nao a quantidade de cenarios.
export const CENARIOS = [
  { chave: "classico_comprador", listingTypeId: "gold_special", buyerFreeShipping: false },
  { chave: "classico_gratis", listingTypeId: "gold_special", buyerFreeShipping: true },
  { chave: "premium_comprador", listingTypeId: "gold_pro", buyerFreeShipping: false },
  { chave: "premium_gratis", listingTypeId: "gold_pro", buyerFreeShipping: true }
] as const;

export type ChaveCenario = (typeof CENARIOS)[number]["chave"];

export type CenarioAvaliado = {
  /** Menor preco que ainda entrega a margem nesta modalidade. */
  precoAlvo: number | null;
  veredito: VerdictTier | null;
  motivos: string[];
  /** Diagnostico do motor de preco quando nao houve cotacao. */
  indisponivelPor: string | null;
};

const CENARIO_VAZIO: CenarioAvaliado = {
  precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null
};
```

Em `CompetitivenessResult`, troque o campo `freteGratisObrigatorio` por:

```ts
  /** Os quatro cenarios, sempre presentes - vazios quando o produto nem chegou a cotar. */
  cenarios: Record<ChaveCenario, CenarioAvaliado>;
  /**
   * Qual cenario alimentou `verdict`/`precoAlvo`. E o base, exceto quando o ML
   * torna o frete gratis obrigatorio naquele preco - ai o base nao existe e o
   * topo cai no "Classico com frete gratis". Null = nenhum cotou.
   */
  cenarioUsado: ChaveCenario | null;
```

Em `blocked()`, devolva os cenários vazios:

```ts
  const cenariosVazios = () =>
    Object.fromEntries(CENARIOS.map((c) => [c.chave, { ...CENARIO_VAZIO }])) as Record<ChaveCenario, CenarioAvaliado>;

  const blocked = (blockedBy: BlockedReason, detalhe?: string | null): CompetitivenessResult => ({
    verdict: null,
    market,
    dimensionUsed,
    blockedBy,
    detalheBloqueio: detalhe ?? null,
    cenarios: cenariosVazios(),
    cenarioUsado: null
  });
```

Substitua todo o bloco que hoje vai de `const cotar = (freteGratis: boolean) =>` até o `return { verdict, market, dimensionUsed, blockedBy: null, freteGratisObrigatorio };` final por:

```ts
  const precosDaFaixa = market.listings.filter((l) => l.usedInBand).map((l) => l.price);

  const avaliados = await Promise.all(
    CENARIOS.map(async (cenario): Promise<[ChaveCenario, CenarioAvaliado]> => {
      const scenario = await calculateMlPricingScenario({
        categoryId: String(input.categoryId).trim(),
        listingTypeId: cenario.listingTypeId,
        initialPrice,
        cost: input.cost!,
        desiredMarginPercent: input.desiredMarginPercent,
        taxPercent: input.taxPercent,
        extraPercent: 0,
        extraFixedFee: input.extraFixedFee ?? 0,
        buyerFreeShipping: cenario.buyerFreeShipping,
        dimensions: dimensionUsed,
        sellerReputation: input.sellerReputation
      });

      // Sem cotacao oficial nao ha veredito - nao existe fallback local de frete,
      // e estimar aqui seria inventar o numero que decide a compra.
      if (scenario.suggestedPrice == null || scenario.quoteConfidence !== "official") {
        return [cenario.chave, { ...CENARIO_VAZIO, indisponivelPor: scenario.missingContext ?? null }];
      }

      const v = priceVerdict({ targetPrice: scenario.suggestedPrice, competitorPrices: precosDaFaixa });
      return [cenario.chave, {
        precoAlvo: scenario.suggestedPrice,
        veredito: v.tier,
        motivos: v.reasons,
        indisponivelPor: null
      }];
    })
  );

  const cenarios = Object.fromEntries(avaliados) as Record<ChaveCenario, CenarioAvaliado>;

  // O topo do resultado e o cenario BASE. Quando o ML torna o frete gratis
  // obrigatorio naquele preco, o base simplesmente nao existe - e cair no
  // "Classico com frete gratis" e a unica leitura correta do mesmo produto.
  const cenarioUsado: ChaveCenario | null =
    cenarios.classico_comprador.precoAlvo != null ? "classico_comprador"
    : cenarios.classico_gratis.precoAlvo != null ? "classico_gratis"
    : null;

  if (!cenarioUsado) {
    return {
      ...blocked("cotacao_indisponivel", cenarios.classico_comprador.indisponivelPor),
      cenarios
    };
  }

  const verdict = priceVerdict({
    targetPrice: cenarios[cenarioUsado].precoAlvo!,
    competitorPrices: precosDaFaixa
  });

  return { verdict, market, dimensionUsed, blockedBy: null, cenarios, cenarioUsado };
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/competitiveness.test.ts && npx tsc --noEmit`
Expected: todos os testes do arquivo passam. O `tsc` vai apontar `freteGratisObrigatorio` na rota e no painel — corrigido nas tarefas 2 e 4.

- [ ] **Step 5: Commit**

```bash
git add lib/opportunities/competitiveness.ts tests/competitiveness.test.ts
git commit -m "feat(competitividade): quatro cenarios de anuncio por produto"
```

---

### Task 2: A rota transmite e grava os quatro cenários

**Files:**
- Modify: `app/api/opportunities/studies/[id]/competitiveness/route.ts`

**Interfaces:**
- Consumes: `cenarios`, `cenarioUsado` de `CompetitivenessResult` (Task 1).
- Produces: cada `produto` do NDJSON e do JSON gravado passa a ter `cenarios` e `cenarioUsado`; some `freteGratisObrigatorio`.

- [ ] **Step 1: Trocar o campo na função `paraTela`**

Em `paraTela`, remova a linha `freteGratisObrigatorio: avaliacao.freteGratisObrigatorio === true,` e o comentário acima dela, e no lugar coloque:

```ts
      // Os quatro cenarios vao inteiros pro cliente e pro JSON gravado: e deles
      // que a planilha sai, sem cotacao nova.
      cenarios: avaliacao.cenarios,
      // Qual cenario alimentou precoAlvo/veredito - a tela avisa quando nao e o base.
      cenarioUsado: avaliacao.cenarioUsado,
```

- [ ] **Step 2: Verificar que o gravado carrega os cenários**

Nenhuma mudança é necessária: o `fim` do stream já grava `produtos`, que é o retorno de `paraTela`. Confirme lendo o bloco `await prisma.sourcingBatch.update({ ... competitivenessJson: JSON.stringify({ ...fim, parametros, produtos }) })` — `produtos` vem de `produtos.push(produto)`, com `produto = paraTela(item, avaliacao)`.

- [ ] **Step 3: Rodar o typecheck**

Run: `npx tsc --noEmit`
Expected: some o erro da rota; sobra o do painel (`freteGratisObrigatorio`), resolvido na Task 4.

- [ ] **Step 4: Commit**

```bash
git add "app/api/opportunities/studies/[id]/competitiveness/route.ts"
git commit -m "feat(competitividade): grava os quatro cenarios na rodada"
```

---

### Task 3: Função pura que vira CSV

**Files:**
- Create: `lib/opportunities/scan-export-csv.ts`
- Test: `tests/scan-export-csv.test.ts`

**Interfaces:**
- Consumes: o JSON gravado em `SourcingBatch.competitivenessJson` (formato produzido na Task 2).
- Produces: `vereditoParaCsv(dados: VereditoGravado): string` e `COLUNAS_DA_PLANILHA: readonly string[]`.

**Regra do top 3:** os três primeiros da faixa que forma a mediana, ordenados por quantidade vendida decrescente — **a mesma expressão que o componente `MaisVendidos` já usa** (`[...naFaixa].sort((a, b) => (b.vendas?.piso ?? 0) - (a.vendas?.piso ?? 0))`). Planilha e tela têm que mostrar o mesmo top.

- [ ] **Step 1: Escrever o teste que falha**

Crie `tests/scan-export-csv.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { vereditoParaCsv, COLUNAS_DA_PLANILHA } from "@/lib/opportunities/scan-export-csv";

const CENARIOS_VAZIOS = {
  classico_comprador: { precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null },
  classico_gratis: { precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null },
  premium_comprador: { precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null },
  premium_gratis: { precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null }
};

const anuncio = (id: string, preco: number, piso: number | null, vendedor: string | null) => ({
  id, titulo: `Anuncio ${id}`, preco, permalink: `https://ml/${id}`, vendedor,
  vendas: piso === null ? null : { piso, aproximado: true }, naFaixa: true
});

const COMPLETO = {
  id: "p1", nome: "Baby Look Juvenil", codigo: "SKU-1", custo: 9.5,
  veredito: "competitivo", bloqueio: null, bloqueioDetalhe: null,
  cenarioUsado: "classico_comprador",
  cenarios: {
    classico_comprador: { precoAlvo: 27.43, veredito: "competitivo", motivos: [], indisponivelPor: null },
    classico_gratis: { precoAlvo: 38.93, veredito: "nao_competitivo", motivos: [], indisponivelPor: null },
    premium_comprador: { precoAlvo: 29.93, veredito: "competitivo", motivos: [], indisponivelPor: null },
    premium_gratis: { precoAlvo: null, veredito: null, motivos: [], indisponivelPor: "frete grátis obrigatório" }
  },
  mercado: { min: 28, mediana: 33.95, max: 90 },
  anuncios: [
    anuncio("a", 28, 500, "LOJA-A"),
    anuncio("b", 33, 900, null),
    anuncio("c", 90, 100, "LOJA-C"),
    { ...anuncio("d", 12, 9999, "PATROCINADO"), naFaixa: false }
  ]
};

const BLOQUEADO = {
  id: "p2", nome: "Vestido Sem Custo", codigo: null, custo: null,
  veredito: null, bloqueio: "custo_ausente", bloqueioDetalhe: null,
  cenarioUsado: null, cenarios: CENARIOS_VAZIOS, mercado: null, anuncios: []
};

const CURTO = {
  id: "p3", nome: "Short Canelado", codigo: "SKU-3", custo: 12,
  veredito: "sem_dados", bloqueio: null, bloqueioDetalhe: null,
  cenarioUsado: "classico_comprador",
  cenarios: { ...CENARIOS_VAZIOS, classico_comprador: { precoAlvo: 31.43, veredito: "sem_dados", motivos: ["amostra:abaixo_do_minimo"], indisponivelPor: null } },
  mercado: { min: 40, mediana: 40, max: 40 },
  anuncios: [anuncio("x", 40, 10, "LOJA-X"), { ...anuncio("y", 55, 5, null), naFaixa: false }]
};

const linhas = (csv: string) => csv.split("\r\n");
const celulas = (linha: string) => linha.split(";");

describe("vereditoParaCsv", () => {
  it("cabecalho tem as 26 colunas e o separador do Excel BR", () => {
    const csv = vereditoParaCsv({ produtos: [COMPLETO] } as never);
    expect(COLUNAS_DA_PLANILHA).toHaveLength(26);
    expect(linhas(csv)[0]).toBe(COLUNAS_DA_PLANILHA.join(";"));
    expect(celulas(linhas(csv)[1])).toHaveLength(26);
  });

  it("um cenario por par de colunas, com virgula decimal", () => {
    const c = celulas(linhas(vereditoParaCsv({ produtos: [COMPLETO] } as never))[1]);
    expect(c[0]).toBe("1");
    expect(c[1]).toBe("Baby Look Juvenil");
    expect(c[2]).toBe("SKU-1");
    expect(c[3]).toBe("9,50");
    expect(c[4]).toBe("27,43");
    expect(c[5]).toBe("Competitivo");
    expect(c[6]).toBe("38,93");
    expect(c[7]).toBe("Não competitivo");
    expect(c[8]).toBe("29,93");
    // Cenario sem cotacao: celula vazia, nunca um numero inventado.
    expect(c[10]).toBe("");
    expect(c[11]).toBe("");
  });

  it("top 3 sai por vendas, so da faixa, e ignora patrocinado fora dela", () => {
    const c = celulas(linhas(vereditoParaCsv({ produtos: [COMPLETO] } as never))[1]);
    expect(c[16]).toBe("33,00");        // Top1 preco - 900 vendas
    expect(c[17]).toBe("");             // Top1 vendedor - o ML nao publicou
    expect(c[18]).toBe("https://ml/b");
    expect(c[19]).toBe("28,00");        // Top2 - 500 vendas
    expect(c[22]).toBe("90,00");        // Top3 - 100 vendas
    expect(c.join(";")).not.toContain("PATROCINADO");
  });

  it("produto bloqueado nao some: sai com o motivo e sem preco", () => {
    const c = celulas(linhas(vereditoParaCsv({ produtos: [BLOQUEADO] } as never))[1]);
    expect(c[1]).toBe("Vestido Sem Custo");
    expect(c[3]).toBe("");
    expect(c[4]).toBe("");
    expect(c[25]).toBe("Custo ausente na planilha");
  });

  it("faixa curta deixa as colunas do top vazias, sem quebrar a linha", () => {
    const c = celulas(linhas(vereditoParaCsv({ produtos: [CURTO] } as never))[1]);
    expect(c).toHaveLength(26);
    expect(c[16]).toBe("40,00");
    expect(c[19]).toBe("");
    expect(c[22]).toBe("");
    expect(c[25]).toContain("1 de 2");
  });

  it("celula com ponto e virgula no nome sai escapada", () => {
    const csv = vereditoParaCsv({ produtos: [{ ...COMPLETO, nome: 'Kit 2; "promo"' }] } as never);
    expect(linhas(csv)[1]).toContain('"Kit 2; ""promo"""');
  });
});
```

- [ ] **Step 2: Rodar e ver falhar**

Run: `npx vitest run tests/scan-export-csv.test.ts`
Expected: FAIL — `Cannot find module '@/lib/opportunities/scan-export-csv'`.

- [ ] **Step 3: Implementar**

Crie `lib/opportunities/scan-export-csv.ts`:

```ts
// A rodada de varredura inteira em CSV: produto, custo, preco-alvo e veredito nos
// quatro cenarios de anuncio, o top 3 de quem mais vende e o motivo de quem ficou
// sem veredito.
//
// Funcao PURA sobre o JSON ja gravado em SourcingBatch.competitivenessJson -
// baixar a planilha nao dispara cotacao nenhuma. Espelha lib/sheet-csv.ts:
// delimitador ";" e decimal com virgula, que e o que o Excel BR abre sem
// dialogo de importacao.
//
// A linha do produto bloqueado NAO some: sai com nome e custo, precos vazios e o
// motivo na ultima coluna. E a mesma regra da tela - ausencia fica visivel.

type Vendas = { piso: number; aproximado: boolean };

type AnuncioGravado = {
  titulo: string;
  preco: number;
  permalink: string;
  vendedor: string | null;
  vendas: Vendas | null;
  naFaixa: boolean;
};

type CenarioGravado = {
  precoAlvo: number | null;
  veredito: string | null;
  motivos: string[];
  indisponivelPor: string | null;
};

type ProdutoGravado = {
  nome: string;
  codigo: string | null;
  custo: number | null;
  bloqueio: string | null;
  bloqueioDetalhe: string | null;
  cenarios: Record<string, CenarioGravado> | undefined;
  mercado: { min: number | null; mediana: number | null; max: number | null } | null;
  anuncios: AnuncioGravado[];
};

export type VereditoGravado = { produtos: ProdutoGravado[] };

const CENARIOS_DA_PLANILHA = [
  { chave: "classico_comprador", rotulo: "Clássico sem frete grátis" },
  { chave: "classico_gratis", rotulo: "Clássico com frete grátis" },
  { chave: "premium_comprador", rotulo: "Premium sem frete grátis" },
  { chave: "premium_gratis", rotulo: "Premium com frete grátis" }
] as const;

// Rotulos proprios da planilha: a tela usa Chip com tom e icone, aqui e texto de
// celula. Manter separado evita a planilha herdar mudanca visual da tela.
const VEREDITO: Record<string, string> = {
  muito_competitivo: "Muito competitivo",
  competitivo: "Competitivo",
  nao_competitivo: "Não competitivo",
  sem_dados: "Sem dados"
};

const BLOQUEIO: Record<string, string> = {
  custo_ausente: "Custo ausente na planilha",
  categoria_ausente: "Categoria não definida",
  dimensao_nao_cadastrada: "Categoria sem peso/dimensão cadastrados",
  cotacao_indisponivel: "Cotação oficial indisponível",
  sem_concorrente: "Nenhum concorrente capturado"
};

export const COLUNAS_DA_PLANILHA = [
  "#", "Produto", "SKU", "Custo",
  ...CENARIOS_DA_PLANILHA.flatMap((c) => [c.rotulo, `${c.rotulo} · veredito`]),
  "Mercado mínimo", "Mercado mediana", "Mercado máximo", "Anúncios na faixa",
  "Top 1 preço", "Top 1 vendedor", "Top 1 link",
  "Top 2 preço", "Top 2 vendedor", "Top 2 link",
  "Top 3 preço", "Top 3 vendedor", "Top 3 link",
  "Observação"
] as const;

const dinheiro = (valor: number | null | undefined) =>
  typeof valor === "number" && Number.isFinite(valor) ? valor.toFixed(2).replace(".", ",") : "";

// Escapa uma celula CSV: aspas se contiver ; " ou quebra de linha.
function csvCell(v: string): string {
  return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

// Mesma ordenacao do bloco "Os que mais vendem" da tela: so quem entrou na faixa,
// por quantidade vendida decrescente. Planilha e tela mostram o mesmo top.
function topTres(anuncios: AnuncioGravado[]): Array<AnuncioGravado | null> {
  const naFaixa = (anuncios ?? []).filter((a) => a.naFaixa);
  const porVendas = [...naFaixa].sort((a, b) => (b.vendas?.piso ?? 0) - (a.vendas?.piso ?? 0));
  return [0, 1, 2].map((i) => porVendas[i] ?? null);
}

function observacao(produto: ProdutoGravado): string {
  if (produto.bloqueio) {
    const rotulo = BLOQUEIO[produto.bloqueio] ?? "Sem veredito";
    return produto.bloqueioDetalhe ? `${rotulo}: ${produto.bloqueioDetalhe}` : rotulo;
  }
  const naFaixa = (produto.anuncios ?? []).filter((a) => a.naFaixa).length;
  const base = produto.cenarios?.classico_comprador ?? produto.cenarios?.classico_gratis;
  if (base?.veredito === "sem_dados") {
    return `Amostra insuficiente: só ${naFaixa} de ${(produto.anuncios ?? []).length} anúncios comparáveis`;
  }
  return "";
}

export function vereditoParaCsv(dados: VereditoGravado): string {
  const linhas = (dados.produtos ?? []).map((produto, indice) => {
    const top = topTres(produto.anuncios ?? []);
    const celulas = [
      String(indice + 1),
      produto.nome ?? "",
      produto.codigo ?? "",
      dinheiro(produto.custo),
      ...CENARIOS_DA_PLANILHA.flatMap((c) => {
        const cenario = produto.cenarios?.[c.chave];
        return [
          dinheiro(cenario?.precoAlvo),
          cenario?.veredito ? VEREDITO[cenario.veredito] ?? cenario.veredito : ""
        ];
      }),
      dinheiro(produto.mercado?.min),
      dinheiro(produto.mercado?.mediana),
      dinheiro(produto.mercado?.max),
      String((produto.anuncios ?? []).filter((a) => a.naFaixa).length),
      ...top.flatMap((a) => [dinheiro(a?.preco), a?.vendedor ?? "", a?.permalink ?? ""]),
      observacao(produto)
    ];
    return celulas.map(csvCell).join(";");
  });

  return [COLUNAS_DA_PLANILHA.map(csvCell).join(";"), ...linhas].join("\r\n");
}
```

- [ ] **Step 4: Rodar e ver passar**

Run: `npx vitest run tests/scan-export-csv.test.ts && npx tsc --noEmit`
Expected: 6 testes passam.

- [ ] **Step 5: Commit**

```bash
git add lib/opportunities/scan-export-csv.ts tests/scan-export-csv.test.ts
git commit -m "feat(varredura): funcao pura que vira a planilha da rodada em CSV"
```

---

### Task 4: Rota de download e botão na tela

**Files:**
- Create: `app/api/opportunities/studies/[id]/competitiveness/planilha/route.ts`
- Modify: `components/opportunities/CompetitivenessPanel.tsx`

**Interfaces:**
- Consumes: `vereditoParaCsv`, `VereditoGravado` (Task 3); `cenarios`/`cenarioUsado` no payload (Task 2).
- Produces: `GET /api/opportunities/studies/[id]/competitiveness/planilha` → `text/csv`.

- [ ] **Step 1: Criar a rota**

Crie `app/api/opportunities/studies/[id]/competitiveness/planilha/route.ts`:

```ts
// Baixa a rodada inteira em CSV, montada do veredito JA GRAVADO - nenhuma cotacao
// acontece aqui, o download e instantaneo. Mesmo gate da rota de competitividade:
// interno com acesso ao projeto, e a rodada e do PROJETO, nao de quem importou.

import { prisma } from "@/lib/prisma";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isCliente } from "@/lib/session";
import { vereditoParaCsv, type VereditoGravado } from "@/lib/opportunities/scan-export-csv";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response("Nao autenticado.", { status: 401 });
  if (isCliente(user)) return new Response("Sem permissao.", { status: 403 });
  const project = await getCurrentProject(user);
  if (!project) return new Response("Selecione um projeto.", { status: 400 });

  const { id } = await context.params;
  const batch = await prisma.sourcingBatch.findFirst({
    where: { id, projectId: project.id, studyType: { in: ["catalog_opportunity", "market_scan"] } },
    select: { name: true, competitivenessJson: true }
  });
  if (!batch) return new Response("Rodada nao encontrada neste projeto.", { status: 404 });
  if (!batch.competitivenessJson) {
    return new Response("Esta rodada ainda nao tem veredito calculado.", { status: 409 });
  }

  let dados: VereditoGravado;
  try {
    dados = JSON.parse(batch.competitivenessJson) as VereditoGravado;
  } catch {
    return new Response("Veredito gravado ilegivel - recalcule a rodada.", { status: 422 });
  }

  const csv = vereditoParaCsv(dados);
  const stamp = new Date().toISOString().slice(0, 10);
  const safeName = batch.name.replace(/[^a-zA-Z0-9-_]+/g, "-").slice(0, 40);
  // BOM (﻿) para o Excel abrir os acentos em UTF-8 corretamente.
  return new Response("﻿" + csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="varredura-${safeName}-${stamp}.csv"`
    }
  });
}
```

- [ ] **Step 2: Trocar `freteGratisObrigatorio` por `cenarioUsado` no painel**

Em `components/opportunities/CompetitivenessPanel.tsx`, no tipo `Produto`, troque a linha `freteGratisObrigatorio?: boolean;` por:

```ts
  cenarioUsado?: string | null;
  cenarios?: Record<string, { precoAlvo: number | null; veredito: string | null; motivos: string[]; indisponivelPor: string | null }>;
```

E na célula do veredito, troque o bloco `{produto.freteGratisObrigatorio && (...)}` por:

```tsx
                        {produto.cenarioUsado === "classico_gratis" && (
                          <p className="mt-1 text-[11px]" style={{ color: "var(--muted)" }}>
                            Cotado com frete grátis — obrigatório do ML neste preço.
                          </p>
                        )}
```

- [ ] **Step 3: Adicionar o botão de download**

No mesmo arquivo, logo depois do `<Button ...>{busy ? "Calculando…" : dados ? "Recalcular" : "Calcular"}</Button>`, acrescente:

```tsx
          {/* Rodada calculada antes dos quatro cenarios nao vira planilha: a
              coluna nao existe no que foi gravado, e inventar celula vazia
              esconderia que o dado esta incompleto. */}
          <a
            className="focus-ring inline-flex items-center rounded-full px-4 py-2 text-sm font-semibold"
            style={
              temCenarios
                ? { background: "var(--panel)", color: "var(--ink)", border: "1px solid var(--line)" }
                : { background: "var(--panel)", color: "var(--muted)", border: "1px solid var(--line)", pointerEvents: "none", opacity: 0.5 }
            }
            aria-disabled={!temCenarios}
            title={temCenarios ? "Baixa a rodada inteira em CSV" : "Recalcule a rodada para gerar a planilha"}
            href={temCenarios ? `/api/opportunities/studies/${studyId}/competitiveness/planilha` : undefined}
          >
            Baixar planilha
          </a>
```

E, junto das outras constantes derivadas dentro do componente (logo depois do `const [erro, setErro] = useState<string | null>(null);`):

```tsx
  // Planilha so existe pra rodada calculada com os quatro cenarios.
  const temCenarios = Boolean(dados?.produtos?.length && dados.produtos[0].cenarios);
```

- [ ] **Step 4: Verificar**

Run: `npx tsc --noEmit && npm test`
Expected: typecheck limpo e suíte inteira verde.

- [ ] **Step 5: Testar na mão contra a rodada real**

```bash
npm run dev
```

Abra `/oportunidades`, clique em **Recalcular** (10–15 min, a tabela vai preenchendo), e depois em **Baixar planilha**. Confira no arquivo:
- 162 linhas + cabeçalho;
- `Vestido Midi Feminino Plus Size Com Botões` com a coluna "Clássico sem frete grátis" **vazia** e "Clássico com frete grátis" em `79,09`;
- `Short Feminino Canelado Com Cordão` com Observação `Amostra insuficiente: só 1 de 60 anúncios comparáveis`;
- abre no Excel/Sheets com acento correto e sem passo de importação.

- [ ] **Step 6: Commit**

```bash
git add "app/api/opportunities/studies/[id]/competitiveness/planilha/route.ts" components/opportunities/CompetitivenessPanel.tsx
git commit -m "feat(varredura): botao que baixa a rodada inteira em CSV"
```

---

### Task 5: Novidade pro usuário e PR

**Files:**
- Modify: `lib/patch-notes.ts`
- Modify: `HANDOFF.md`

- [ ] **Step 1: Entrada em `lib/patch-notes.ts`**

No TOPO do array `PATCH_NOTES`:

```ts
  {
    date: "2026-08-25",
    title: "Baixe a varredura inteira em planilha",
    description: "A varredura passou a calcular os quatro tipos de anúncio de uma vez — Clássico e Premium, com e sem frete grátis — e um botão baixa a rodada inteira em CSV: produto, SKU, custo, o preço-alvo e o veredito de cada modalidade, o preço dos três anúncios que mais vendem e o motivo de quem ficou sem veredito. Abre direto no Excel."
  },
```

- [ ] **Step 2: Entrada no `HANDOFF.md`**

Logo abaixo do título do arquivo, uma seção `## Sessao 2026-08-25 (planilha da varredura)` com: o que mudou no motor (quatro cotações em paralelo, retry de frete grátis substituído por `cenarioUsado`), a medição de 19s/produto que justificou calcular sempre os quatro, e a contagem final de `npm test`.

- [ ] **Step 3: Suíte completa e PR**

```bash
npx tsc --noEmit && npm test
git add lib/patch-notes.ts HANDOFF.md
git commit -m "docs: novidade e handoff da planilha da varredura"
git push -u origin feat/planilha-varredura
gh pr create --base main --title "feat(varredura): planilha da rodada com os quatro cenarios e o top 3" --body "<resumo + contagem de testes>"
```

- [ ] **Step 4: Esperar CI verde antes de pedir merge**

Run: `gh pr checks <numero>`
Expected: `typecheck-e-testes  pass`. Não mergear sem o Filipe testar local.

---

## Revisão do plano contra a spec

| requisito da spec | onde |
| --- | --- |
| Quatro cotações em paralelo sobre a mesma faixa | Task 1 |
| `CenarioAvaliado` com preço, veredito, motivos, motivo da indisponibilidade | Task 1 |
| `verdict`/`precoAlvo` continuam apontando pro cenário base | Task 1 (`cenarioUsado`) |
| Retry de frete grátis obrigatório sai | Task 1 (substituído por `cenarioUsado`) |
| Tela mantém o aviso de cenário substituído | Task 4, Step 2 |
| `cenarios` dentro do `competitivenessJson` | Task 2 |
| Rodada antiga → botão desabilitado | Task 4, Step 3 (`temCenarios`) |
| Rota `/planilha` sem cotação, mesmo gate de acesso | Task 4, Step 1 |
| CSV `;` + BOM + vírgula decimal, padrão `sheet-csv.ts` | Task 3 e Task 4, Step 1 |
| 26 colunas na ordem da spec | Task 3 (`COLUNAS_DA_PLANILHA`) |
| Top 3 da faixa, por vendas, igual à tela | Task 3 (`topTres`) |
| Linha do bloqueado não some, motivo em Observação | Task 3 (`observacao`) |
| "sem dados" com `só N de M anúncios comparáveis` | Task 3 (`observacao`) |
| Top incompleto e vendedor ausente → célula vazia | Task 3 (`topTres`, teste da faixa curta) |
| Um arquivo de teste sobre a função pura | Task 3 |
| Novidade pro usuário (CLAUDE.md) | Task 5 |
