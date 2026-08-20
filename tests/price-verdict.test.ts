import { describe, expect, it } from "vitest";
import { parseSoldBand, topBySold } from "@/lib/opportunities/sold-band";
import { MIN_AMOSTRA, priceVerdict } from "@/lib/opportunities/price-verdict";
import { marketBand, type ComparableRow } from "@/lib/opportunities/market-band";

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
});

describe("marketBand", () => {
  const card = (id: string, price: number | null, vendidos: string, extra: Partial<ComparableRow> = {}): ComparableRow => ({
    id, title: `Anuncio ${id}`, price, permalink: `https://ml/${id}`, position: 1,
    included: null, fullShipping: null, sellerId: null,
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
});
