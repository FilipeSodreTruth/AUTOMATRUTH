import { paraTela } from "@/lib/opportunities/competitiveness-view";
import { marketBand, type ComparableRow } from "@/lib/opportunities/market-band";
import { priceVerdict } from "@/lib/opportunities/price-verdict";
import { CENARIOS } from "@/lib/opportunities/competitiveness";

export function selectionFixture() {
  const comparables: ComparableRow[] = [20, 60, 900].map((price, i) => ({
    id: `c${i + 1}`, title: `Torneira ${i + 1}`, price, permalink: `https://example.com/c${i + 1}`,
    position: i + 1, included: null, fullShipping: false, freeShipping: false,
    sponsored: false, sellerId: null, rawData: "{}", reviewedAt: null
  }));
  const item = { id: "p1", inputName: "Torneira", sourceCode: "SKU1", cost: 10, categoryId: "MLB1", categoryStatus: "suggested", comparables };
  const verdict = priceVerdict({ targetPrice: 45, competitorPrices: [20, 60, 900] });
  const previous = paraTela(item, {
    market: marketBand(comparables, 10, item.inputName), verdict,
    dimensionUsed: { label: "Torneiras", source: "manual", weightG: 500, heightCm: 10, widthCm: 10, lengthCm: 20 },
    blockedBy: null, cenarioUsado: "classico_comprador",
    cenarios: Object.fromEntries(CENARIOS.map(c => [c.chave, { precoAlvo: 45, veredito: verdict.tier, motivos: verdict.reasons, indisponivelPor: null, exigeFreteGratis: false }])) as never
  });
  const snapshot = {
    calculadoEm: "2026-10-20T20:00:00.000Z", calculadoPor: "Operador",
    parametros: { desiredMarginPercent: 20, taxPercent: 6, extraFixedFee: 0 },
    categoriasSemDimensao: [], resumo: { contagem: { sem_dados: 1 }, bloqueios: {} }, produtos: [previous]
  };
  return { item, previous, snapshot };
}
