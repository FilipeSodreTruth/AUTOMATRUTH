import { describe, expect, it, vi, beforeEach } from "vitest";
import type { ComparableRow } from "@/lib/opportunities/market-band";

// A cotacao oficial bate na API do ML; aqui so nos importa COMO o orquestrador
// reage ao que ela devolve.
const calculateMlPricingScenario = vi.fn();
vi.mock("@/lib/ml-pricing-scenarios", () => ({
  calculateMlPricingScenario: (...args: unknown[]) => calculateMlPricingScenario(...args)
}));

// A dimensao por categoria vive no banco e cai na IA quando falta; aqui interessa
// so COMO o orquestrador reage ao que ela devolve.
const ensureDimensionForCategory = vi.fn();
vi.mock("@/lib/opportunities/category-dimensions", () => ({
  ensureDimensionForCategory: (...args: unknown[]) => ensureDimensionForCategory(...args)
}));

const { evaluateCompetitiveness } = await import("@/lib/opportunities/competitiveness");


const CATEGORIA_CADASTRADA = "MLB269582";

function card(id: string, price: number, vendidos: string): ComparableRow {
  return {
    id, title: `Anuncio ${id}`, price, permalink: `https://ml/${id}`, position: 1,
    included: null, fullShipping: null, freeShipping: null, sponsored: false, sellerId: null,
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
  ensureDimensionForCategory.mockReset();
  ensureDimensionForCategory.mockImplementation(async (id: string) =>
    id === CATEGORIA_CADASTRADA
      ? { label: "Organizadores de Malas", source: "ia", weightG: 300, heightCm: 8, widthCm: 20, lengthCm: 25 }
      : null
  );
  calculateMlPricingScenario.mockReset();
  calculateMlPricingScenario.mockResolvedValue({ suggestedPrice: 40, quoteConfidence: "official" });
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
    const manual = { label: "medido na mao", source: "manual" as const, weightG: 500, heightCm: 10, widthCm: 20, lengthCm: 30 };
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

describe("dimensão por categoria", () => {
  it("usa a dimensão da categoria e diz que veio da IA", async () => {
    const r = await evaluateCompetitiveness(BASE);
    expect(r.dimensionUsed).toMatchObject({ label: "Organizadores de Malas", source: "ia" });
  });

  it("categoria sem dimensão nem estimativa fica sem veredito - nunca um chute", async () => {
    // A IA pode falhar ou devolver valor fora dos limites de sanidade. Nesse caso
    // o produto vai pra revisao, porque frete inventado vira veredito inventado
    // sobre comprar ou nao.
    const r = await evaluateCompetitiveness({ ...BASE, categoryId: "MLB999999" });
    expect(r.blockedBy).toBe("dimensao_nao_cadastrada");
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });

  it("dimensão manual vence a da categoria", async () => {
    const manual = { label: "medido na mao", source: "manual" as const, weightG: 500, heightCm: 10, widthCm: 20, lengthCm: 30 };
    const r = await evaluateCompetitiveness({ ...BASE, categoryId: "MLB999999", dimensionOverride: manual });
    expect(r.blockedBy).toBeNull();
    expect(r.dimensionUsed).toEqual(manual);
  });
});
