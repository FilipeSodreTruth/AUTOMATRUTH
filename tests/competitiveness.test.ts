import { describe, expect, it, vi, beforeEach } from "vitest";
import type { ComparableRow } from "@/lib/opportunities/market-band";

// A cotacao oficial bate na API do ML; aqui so nos importa COMO o orquestrador
// reage ao que ela devolve.
const calculateMlPricingScenario = vi.fn();
vi.mock("@/lib/ml-pricing-scenarios", () => ({
  calculateMlPricingScenario: (...args: unknown[]) => calculateMlPricingScenario(...args)
}));

const { evaluateCompetitiveness } = await import("@/lib/opportunities/competitiveness");
const { dimensionForCategory, missingDimensionCategories } =
  await import("@/lib/opportunities/category-dimensions");

const CATEGORIA_CADASTRADA = "MLB269582";

function card(id: string, price: number, vendidos: string): ComparableRow {
  return {
    id, title: `Anuncio ${id}`, price, permalink: `https://ml/${id}`, position: 1,
    included: null, fullShipping: null, sponsored: false, sellerId: null,
    rawData: JSON.stringify({ rawText: `R$ ${price} ${vendidos}` })
  };
}

const MERCADO = [
  card("a", 30, "+5mil vendidos"), card("b", 45, "+4mil vendidos"),
  card("c", 55, "+3mil vendidos"), card("d", 60, "+2mil vendidos"),
  card("e", 90, "+1mil vendidos")
];

const BASE = {
  cost: 10,
  categoryId: CATEGORIA_CADASTRADA,
  comparables: MERCADO,
  desiredMarginPercent: 20,
  taxPercent: 6,
  sellerReputation: "green" as never
};

beforeEach(() => {
  calculateMlPricingScenario.mockReset();
  calculateMlPricingScenario.mockResolvedValue({ suggestedPrice: 40, quoteConfidence: "official" });
});

describe("category-dimensions", () => {
  it("devolve null pra categoria nao cadastrada em vez de um default global", () => {
    // Um default global daria veredito pra tudo e estaria errado em silencio.
    expect(dimensionForCategory("MLB999999")).toBeNull();
    expect(dimensionForCategory(null)).toBeNull();
    expect(dimensionForCategory(CATEGORIA_CADASTRADA)).not.toBeNull();
  });

  it("lista as categorias sem cadastro, sem repetir", () => {
    expect(missingDimensionCategories(["MLB999", "MLB999", CATEGORIA_CADASTRADA, null]))
      .toEqual(["MLB999"]);
  });
});

describe("evaluateCompetitiveness", () => {
  it("emite veredito e expoe a dimensao usada na cotacao", async () => {
    const r = await evaluateCompetitiveness(BASE);
    expect(r.blockedBy).toBeNull();
    expect(r.verdict?.tier).toBe("competitivo"); // alvo 40 <= mediana 55
    // A dimensao vai pra tela: erro grosseiro de categoria fica visivel.
    expect(r.dimensionUsed?.label).toBe("Organizadores de Malas");
  });

  it("nao cota - e nao da veredito - quando a categoria nao tem dimensao", async () => {
    const r = await evaluateCompetitiveness({ ...BASE, categoryId: "MLB999999" });
    expect(r.blockedBy).toBe("dimensao_nao_cadastrada");
    expect(r.verdict).toBeNull();
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("dimensao manual vence a da categoria (retentativa do operador)", async () => {
    const manual = { label: "medido na mao", weightG: 500, heightCm: 10, widthCm: 20, lengthCm: 30 };
    const r = await evaluateCompetitiveness({ ...BASE, categoryId: "MLB999999", dimensionOverride: manual });
    expect(r.blockedBy).toBeNull();
    expect(r.dimensionUsed).toEqual(manual);
  });

  it("cotacao indisponivel vira pendencia de revisao, nunca veredito estimado", async () => {
    calculateMlPricingScenario.mockResolvedValue({ suggestedPrice: null, quoteConfidence: "unavailable" });
    const r = await evaluateCompetitiveness(BASE);
    expect(r.blockedBy).toBe("cotacao_indisponivel");
    expect(r.verdict).toBeNull();
  });

  it("bloqueia por custo ausente e por falta de concorrente, sem gastar cotacao", async () => {
    expect((await evaluateCompetitiveness({ ...BASE, cost: null })).blockedBy).toBe("custo_ausente");
    expect((await evaluateCompetitiveness({ ...BASE, comparables: [] })).blockedBy).toBe("sem_concorrente");
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("cota como Classico e com frete pago pelo comprador", async () => {
    await evaluateCompetitiveness(BASE);
    expect(calculateMlPricingScenario).toHaveBeenCalledWith(
      expect.objectContaining({ listingTypeId: "gold_special", buyerFreeShipping: false })
    );
  });

  it("devolve o mercado mesmo quando bloqueia - a evidencia nao se perde", async () => {
    const r = await evaluateCompetitiveness({ ...BASE, cost: null });
    expect(r.market.listings).toHaveLength(MERCADO.length);
  });
});

describe("dimensão informada na tela", () => {
  it("destrava o veredito de categoria não cadastrada", async () => {
    // Caso real: um lote de roupa caiu nas categorias MLB3112 e MLB108704, que
    // nao estao na tabela - os quatro produtos ficariam sem veredito nenhum e a
    // ferramenta seria inutil justamente no caso comum.
    const daTela = { label: "informado na tela", weightG: 200, heightCm: 3, widthCm: 25, lengthCm: 30 };
    const r = await evaluateCompetitiveness({ ...BASE, categoryId: "MLB108704", dimensionOverride: daTela });
    expect(r.blockedBy).toBeNull();
    expect(r.dimensionUsed).toEqual(daTela);
  });

  it("sem dimensão e sem cadastro, continua sem veredito - nunca um chute", async () => {
    const r = await evaluateCompetitiveness({ ...BASE, categoryId: "MLB108704" });
    expect(r.blockedBy).toBe("dimensao_nao_cadastrada");
  });
});
