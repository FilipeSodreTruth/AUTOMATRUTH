import { describe, expect, it } from "vitest";
import { parseSoldBand, topBySold } from "@/lib/opportunities/sold-band";
import { MIN_AMOSTRA, priceVerdict } from "@/lib/opportunities/price-verdict";
import { marketBand, type ComparableRow } from "@/lib/opportunities/market-band";
import { contarLogistica, logisticaLabel } from "@/lib/opportunities/logistic-labels";

describe("parseSoldBand", () => {
  it("le os formatos que o card do ML publica", () => {
    expect(parseSoldBand("+5mil vendidos")).toMatchObject({ floor: 5000, approximate: true });
    expect(parseSoldBand("+100 vendidos")).toMatchObject({ floor: 100, approximate: true });
    expect(parseSoldBand("1 vendido")).toMatchObject({ floor: 1, approximate: false });
    expect(parseSoldBand("Novo | +50 vendidos")).toMatchObject({ floor: 50, approximate: true });
  });

  it("entende separador de milhar e decimal em pt-BR", () => {
    expect(parseSoldBand("10.000+ vendidos")?.floor).toBe(10000);
    expect(parseSoldBand("+1,5mil vendidos")?.floor).toBe(1500);
  });

  it("devolve null quando nao ha venda no texto (nao zero)", () => {
    // Zero e "vendeu nada"; null e "nao sei". Confundir os dois faria anuncio sem
    // o rotulo parecer fracasso de vendas.
    expect(parseSoldBand("Frete gratis")).toBeNull();
    expect(parseSoldBand("")).toBeNull();
    expect(parseSoldBand(null)).toBeNull();
  });
});

describe("topBySold", () => {
  const card = (id: string, texto: string, position: number) => ({ id, texto, position });
  const ler = (c: { texto: string; position: number }) => ({ sold: parseSoldBand(c.texto), position: c.position });

  it("ordena pela faixa de vendas, nao pela posicao", () => {
    const cards = [card("a", "+100 vendidos", 1), card("b", "+5mil vendidos", 2), card("c", "+1mil vendidos", 3)];
    expect(topBySold(cards, ler, 2).map((c) => c.id)).toEqual(["b", "c"]);
  });

  it("desempata pela posicao da busca dentro da mesma faixa", () => {
    const cards = [card("a", "+5mil vendidos", 7), card("b", "+5mil vendidos", 2)];
    expect(topBySold(cards, ler, 2).map((c) => c.id)).toEqual(["b", "a"]);
  });

  it("descarta card sem faixa legivel em vez de trata-lo como zero", () => {
    const cards = [card("a", "Frete gratis", 1), card("b", "+10 vendidos", 2)];
    expect(topBySold(cards, ler, 5).map((c) => c.id)).toEqual(["b"]);
  });
});

describe("priceVerdict", () => {
  // Mercado com mediana 60: o exemplo que o Filipe descreveu.
  const MERCADO = [30, 45, 55, 60, 65, 80, 90];

  it("muito competitivo quando o preco-alvo fica abaixo do menor concorrente", () => {
    const v = priceVerdict({ targetPrice: 28, competitorPrices: MERCADO });
    expect(v.tier).toBe("muito_competitivo");
    expect(v.reasons[0]).toBe("veredito:abaixo_do_menor_preco");
  });

  it("competitivo quando cabe entre o menor preco e a mediana", () => {
    expect(priceVerdict({ targetPrice: 50, competitorPrices: MERCADO }).tier).toBe("competitivo");
    // O proprio limite conta como competitivo (<=, nao <).
    expect(priceVerdict({ targetPrice: 60, competitorPrices: MERCADO }).tier).toBe("competitivo");
    expect(priceVerdict({ targetPrice: 30, competitorPrices: MERCADO }).tier).toBe("muito_competitivo");
  });

  it("nao competitivo acima da mediana, dizendo quanto falta baixar", () => {
    const v = priceVerdict({ targetPrice: 75, competitorPrices: MERCADO });
    expect(v.tier).toBe("nao_competitivo");
    expect(v.gapToMedian).toBe(15);
    expect(v.gapPercent).toBe(25);
  });

  it("sem_dados com amostra pequena - nunca 'nao competitivo' por falta de dado", () => {
    const v = priceVerdict({ targetPrice: 75, competitorPrices: [10, 20] });
    expect(v.tier).toBe("sem_dados");
    expect(v.sampleSize).toBeLessThan(MIN_AMOSTRA);
  });

  it("marca dispersao alta para revisao humana (busca provavelmente errada)", () => {
    // Precos que nao podem ser o mesmo produto: a busca pelo nome trouxe lixo.
    const v = priceVerdict({ targetPrice: 50, competitorPrices: [10, 12, 15, 400, 900] });
    expect(v.reasons).toContain("confianca:dispersao_alta");
  });

  it("ignora preco invalido em vez de contaminar a mediana", () => {
    const v = priceVerdict({ targetPrice: 50, competitorPrices: [...MERCADO, 0, -5, NaN] });
    expect(v.sampleSize).toBe(MERCADO.length);
  });

  it("compara com um anúncio escolhido manualmente e sinaliza a amostra pequena", () => {
    const v = priceVerdict({ targetPrice: 75, competitorPrices: [60], manualSelection: true });
    expect(v.tier).toBe("nao_competitivo");
    expect(v.gapToMedian).toBe(15);
    expect(v.reasons).toContain("amostra:manual_pequena");
    expect(priceVerdict({ targetPrice: 50, competitorPrices: [60], manualSelection: true }).tier).toBe("muito_competitivo");
    expect(priceVerdict({ targetPrice: 50, competitorPrices: [], manualSelection: true }).tier).toBe("sem_dados");
  });
});

describe("marketBand", () => {
  const card = (id: string, price: number | null, vendidos: string, extra: Partial<ComparableRow> = {}): ComparableRow => ({
    id, title: `Anuncio ${id}`, price, permalink: `https://ml/${id}`, position: 1,
    included: null, fullShipping: null, freeShipping: null, sponsored: false, sellerId: null,
    rawData: JSON.stringify({ rawText: `R$ ${price} ${vendidos}` }), ...extra
  });

  it("monta a faixa so com os mais vendidos e marca quem entrou", () => {
    const rows = [
      card("a", 30, "+5mil vendidos"),
      card("b", 60, "+1mil vendidos"),
      card("c", 900, "+10 vendidos"), // vende pouco: fica fora da faixa
    ];
    const band = marketBand(rows, 2);
    expect(band.bandSize).toBe(2);
    expect(band.listings.filter((l) => l.usedInBand).map((l) => l.id)).toEqual(["a", "b"]);
    // O anuncio de R$900 nao contamina a mediana...
    expect(band.summary?.median).toBe(45);
    // ...mas continua visivel na tela, so que fora da faixa.
    expect(band.listings).toHaveLength(3);
  });

  it("respeita a exclusao feita na revisao humana", () => {
    const rows = [card("a", 30, "+5mil vendidos", { included: false }), card("b", 60, "+1mil vendidos")];
    const band = marketBand(rows, 5);
    expect(band.listings.map((l) => l.id)).toEqual(["b"]);
  });

  it("conta quantos anuncios nao tinham faixa de vendas legivel", () => {
    const rows = [card("a", 30, "+5mil vendidos"), card("b", 60, "sem rotulo")];
    expect(marketBand(rows, 5).withoutSold).toBe(1);
  });

  it("sem comparavel valido devolve faixa vazia, nao erro", () => {
    expect(marketBand([card("a", null, "+5mil vendidos")], 5).summary).toBeNull();
  });

  it("na revisão manual usa exatamente os escolhidos, sem reposição automática", () => {
    const rows = [
      card("errado", 900, "+10mil vendidos", { included: false }),
      card("certo", 30, "sem rotulo", { included: true }),
      card("novo", 5, "+20mil vendidos")
    ];
    const band = marketBand(rows, 10, "Produto", true);
    expect(band.summary?.median).toBe(30);
    expect(band.listings.filter(l => l.usedInBand).map(l => l.id)).toEqual(["certo"]);
    expect(band.listings.map(l => l.id)).toEqual(["errado", "certo", "novo"]);
    expect(band.manualSelection).toBe(true);
  });

  it("a confirmação manual pode incluir um anúncio descartado pelo filtro automático", () => {
    const rows = [card("kit", 45, "+100 vendidos", { title: "Kit 10 Torneiras", sponsored: true, included: true })];
    expect(marketBand(rows, 10, "Torneira", true).summary?.median).toBe(45);
    expect(marketBand(rows, 10, "Torneira", true).sponsoredIgnored).toBe(0);
    expect(marketBand(rows, 10, "Torneira").bandSize).toBe(0);
  });

  it("a seleção manual preserva mais de dez escolhidos e permite desmarcar todos", () => {
    const rows = Array.from({ length: 12 }, (_, i) => card(`p${i}`, 30 + i, "+100 vendidos", { included: true }));
    expect(marketBand(rows, 10, undefined, true).bandSize).toBe(12);
    expect(marketBand(rows.map(row => ({ ...row, included: false })), 10, undefined, true).summary).toBeNull();
  });
});

describe("marketBand: ranking depende do que a pagina publica", () => {
  const c = (id: string, price: number, extra: Partial<ComparableRow> = {}, raw: object = {}): ComparableRow => ({
    id, title: `Anuncio ${id}`, price, permalink: `https://ml/${id}`, position: Number(id.slice(1)),
    included: null, fullShipping: null, freeShipping: null, sponsored: false, sellerId: null,
    rawData: JSON.stringify(raw), ...extra
  });

  it("usa VENDAS quando o card publica (sessao logada mostra '+10mil vendidos')", () => {
    const rows = [
      c("p1", 90, {}, { rawText: "4.4 | +1000 vendidos" }),
      c("p2", 30, {}, { rawText: "4.6 | +10mil vendidos" })
    ];
    const band = marketBand(rows, 1);
    expect(band.ranking).toBe("vendas");
    // O de MAIS vendas entra, mesmo estando depois na pagina.
    expect(band.listings.find((l) => l.usedInBand)?.id).toBe("p2");
  });

  it("cai em RELEVANCIA quando nenhum card traz vendas (sessao anonima)", () => {
    const rows = [c("p1", 90, {}, { rawText: "Frete gratis" }), c("p2", 30, {}, { rawText: "Frete gratis" })];
    const band = marketBand(rows, 1);
    expect(band.ranking).toBe("relevancia");
    // Sem vendas, manda a ordem organica do ML.
    expect(band.listings.find((l) => l.usedInBand)?.id).toBe("p1");
  });

  it("selo MAIS VENDIDO passa na frente da posicao organica", () => {
    const rows = [c("p1", 90), c("p2", 30, {}, { bestSeller: true })];
    const band = marketBand(rows, 1);
    expect(band.listings.find((l) => l.usedInBand)?.id).toBe("p2");
  });

  it("patrocinado nunca entra na faixa, mas continua visivel", () => {
    // Ele esta no topo porque pagou, nao porque vende - 10 dos 56 cards da
    // verificacao real eram anuncio.
    const rows = [c("p1", 300, { sponsored: true }), c("p2", 30), c("p3", 40)];
    const band = marketBand(rows, 10);
    expect(band.sponsoredIgnored).toBe(1);
    expect(band.bandSize).toBe(2);
    expect(band.summary?.max).toBe(40);
    expect(band.listings).toHaveLength(3);
  });
});

describe("vendas vindas do payload de telemetria do ML", () => {
  const c = (id: string, price: number, raw: object, position = 1): ComparableRow => ({
    id, title: `Anuncio ${id}`, price, permalink: `https://ml/${id}`, position,
    included: null, fullShipping: null, freeShipping: null, sponsored: false, sellerId: null,
    rawData: JSON.stringify(raw)
  });

  it("o numero do payload vence o texto do card", () => {
    // O card dizia "+100 vendidos" mas a telemetria diz 10000 - o texto e so o
    // que coube na tela; o payload e o dado.
    const rows = [
      c("a", 30, { soldQuantity: 10000, rawText: "+100 vendidos" }),
      c("b", 90, { soldQuantity: 500, rawText: "+5mil vendidos" })
    ];
    const band = marketBand(rows, 1);
    expect(band.ranking).toBe("vendas");
    expect(band.listings.find((l) => l.usedInBand)?.id).toBe("a");
  });

  it("carrega o tipo de logistica pra tela", () => {
    const band = marketBand([c("a", 30, { soldQuantity: 10, logisticType: "fulfillment" })], 5);
    expect(band.listings[0].logisticType).toBe("fulfillment");
  });

  it("soldQuantity zero e um dado, nao ausencia", () => {
    // Anuncio que nao vendeu nada e informacao util; tratar como null o faria
    // sumir da faixa e inflar a mediana com os que vendem.
    const band = marketBand([c("a", 30, { soldQuantity: 0 }), c("b", 40, { soldQuantity: 5 })], 5);
    expect(band.ranking).toBe("vendas");
    expect(band.bandSize).toBe(2);
  });
});

describe("logisticaLabel", () => {
  it("traduz os tipos do ML e nao esconde tipo novo", () => {
    expect(logisticaLabel("fulfillment")).toBe("Full");
    expect(logisticaLabel("self_service")).toBe("Flex");
    expect(logisticaLabel("cross_docking")).toBe("Coleta");
    // Tipo desconhecido volta cru em vez de virar null - sumir com ele esconderia
    // uma mudanca do ML.
    expect(logisticaLabel("modalidade_nova")).toBe("modalidade_nova");
    expect(logisticaLabel(null)).toBeNull();
  });

  it("conta por tipo para o resumo da rodada", () => {
    expect(contarLogistica(["fulfillment", "fulfillment", "cross_docking", null]))
      .toEqual([{ label: "Full", total: 2 }, { label: "Coleta", total: 1 }]);
  });
});
