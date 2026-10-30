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

const { evaluateCompetitiveness, CENARIOS } = await import("@/lib/opportunities/competitiveness");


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

  it("o recálculo respeita o único concorrente confirmado pelo operador nos quatro cenários", async () => {
    const r = await evaluateCompetitiveness({
      ...BASE, manualSelection: true,
      comparables: MERCADO.map(row => ({ ...row, included: row.id === "e" }))
    });
    expect(r.market.bandSize).toBe(1);
    expect(r.market.summary?.median).toBe(90);
    expect(r.verdict?.tier).toBe("muito_competitivo");
    expect(r.verdict?.reasons).toContain("amostra:manual_pequena");
    expect(Object.values(r.cenarios).every(c => c.veredito === "muito_competitivo")).toBe(true);
  });

  it("recalcular com seleção vazia cota os custos atuais sem emitir comparação e permite voltar a selecionar", async () => {
    const { paraTela } = await import("@/lib/opportunities/competitiveness-view");
    const { recalculateScanSelection } = await import("@/lib/opportunities/scan-selection");
    const comparables = MERCADO.map(row => ({ ...row, included: false }));
    const empty = await evaluateCompetitiveness({ ...BASE, comparables, manualSelection: true });
    expect(empty.blockedBy).toBe("sem_concorrente");
    expect(empty.verdict).toBeNull();
    expect(empty.cenarios.classico_comprador.precoAlvo).toBe(40);
    expect(empty.cenarios.classico_comprador.veredito).toBeNull();
    const item = { id: "p1", inputName: "Produto", sourceCode: null, cost: 10, categoryId: CATEGORIA_CADASTRADA, categoryStatus: "suggested", comparables };
    const restored = recalculateScanSelection(item, paraTela(item, empty), ["e"]);
    expect(restored.veredito).toBe("muito_competitivo");
    expect(restored.precoAlvo).toBe(40);
    expect(restored.mercado?.mediana).toBe(90);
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
        ? { suggestedPrice: 50, quoteConfidence: "official", missingContext: null, mandatoryFreeShipping: true }
        : { suggestedPrice: null, quoteConfidence: "unavailable", missingContext: "frete grátis obrigatório para o preço e contexto informados", mandatoryFreeShipping: true }
    );

    const r = await evaluateCompetitiveness(BASE);
    expect(r.cenarios.classico_comprador.precoAlvo).toBeNull();
    expect(r.cenarios.classico_comprador.indisponivelPor).toContain("frete grátis obrigatório");
    expect(r.cenarios.classico_gratis.precoAlvo).toBe(50);
    expect(r.cenarioUsado).toBe("classico_gratis");
    expect(r.blockedBy).toBeNull();
    expect(r.verdict?.targetPrice).toBe(50);
  });

  it("falha do base que NAO e frete obrigatorio nao promove o cenario de frete gratis", async () => {
    // Sem o discriminador, qualquer falha do base fazia o produto sair
    // competitivo com o preco (mais alto) do frete gratis, rotulado com um
    // motivo que nao aconteceu - e a planilha nem levava observacao.
    calculateMlPricingScenario.mockImplementation(async (input: { buyerFreeShipping: boolean }) =>
      input.buyerFreeShipping
        ? { suggestedPrice: 50, quoteConfidence: "official", missingContext: null, mandatoryFreeShipping: false }
        : {
            suggestedPrice: null,
            quoteConfidence: "unavailable",
            missingContext: "não houve convergência após 40 iterações",
            mandatoryFreeShipping: false
          }
    );

    const r = await evaluateCompetitiveness(BASE);
    expect(r.cenarios.classico_gratis.precoAlvo).toBe(50);
    expect(r.cenarioUsado).toBeNull();
    expect(r.blockedBy).toBe("cotacao_indisponivel");
    expect(r.detalheBloqueio).toBe("não houve convergência após 40 iterações");
    expect(r.verdict).toBeNull();
  });

  it("cada cenario cota com o par listingTypeId/buyerFreeShipping do seu rotulo", async () => {
    // Trocar duas linhas de CENARIOS entregaria "Premium sem frete gratis"
    // carregando o preco COM frete gratis: numero menor sob o cabecalho errado.
    await evaluateCompetitiveness(BASE);
    // A cotacao dispara na ordem de CENARIOS (a chamada acontece antes do
    // primeiro await de cada cenario), entao a i-esima chamada e a i-esima chave.
    const porChave = Object.fromEntries(
      calculateMlPricingScenario.mock.calls.map((args: unknown[], i: number) => {
        const input = args[0] as { listingTypeId: string; buyerFreeShipping: boolean };
        return [CENARIOS[i].chave, { listingTypeId: input.listingTypeId, buyerFreeShipping: input.buyerFreeShipping }];
      })
    );
    expect(porChave).toEqual({
      classico_comprador: { listingTypeId: "gold_special", buyerFreeShipping: false },
      classico_gratis: { listingTypeId: "gold_special", buyerFreeShipping: true },
      premium_comprador: { listingTypeId: "gold_pro", buyerFreeShipping: false },
      premium_gratis: { listingTypeId: "gold_pro", buyerFreeShipping: true }
    });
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
      precoAlvo: null, veredito: null, motivos: [], indisponivelPor: null, exigeFreteGratis: false
    });
    expect(calculateMlPricingScenario).not.toHaveBeenCalled();
  });
});
