import { CENARIOS, type CenarioAvaliado, type ChaveCenario, type CompetitivenessResult } from "./competitiveness";
import { paraTela, type ItemDoEstudo, type ProdutoCompetitividade } from "./competitiveness-view";
import { marketBand, type ComparableRow } from "./market-band";
import { priceVerdict } from "./price-verdict";

export function hasManualScanSelection(rows: readonly ComparableRow[]) {
  return rows.some(row => row.reviewedAt != null && typeof row.included === "boolean");
}

// A escolha de concorrentes altera a comparação, não os custos ou as cotações
// oficiais já gravadas. Não faz chamadas externas ao revisar a seleção.
export function recalculateScanSelection(
  item: ItemDoEstudo & { comparables: readonly ComparableRow[] },
  previous: ProdutoCompetitividade,
  selectedIds: readonly string[]
): ProdutoCompetitividade {
  const selected = new Set(selectedIds);
  const market = marketBand(item.comparables.map(row => ({ ...row, included: selected.has(row.id) })), 10, item.inputName, true);
  const prices = market.listings.filter(l => l.usedInBand).map(l => l.price);
  const cenarios = Object.fromEntries(CENARIOS.map(({ chave }) => {
    const prior = previous.cenarios[chave];
    const verdict = prices.length && prior.precoAlvo != null
      ? priceVerdict({ targetPrice: prior.precoAlvo, competitorPrices: prices, manualSelection: true })
      : null;
    return [chave, { ...prior, veredito: verdict?.tier ?? null, motivos: verdict?.reasons ?? [] }];
  })) as Record<ChaveCenario, CenarioAvaliado>;
  const cenarioUsado: ChaveCenario | null = cenarios.classico_comprador.precoAlvo != null ? "classico_comprador"
    : cenarios.classico_comprador.exigeFreteGratis && cenarios.classico_gratis.precoAlvo != null ? "classico_gratis" : null;
  const blockedBy: CompetitivenessResult["blockedBy"] = !item.cost || item.cost <= 0 ? "custo_ausente"
    : !item.categoryId ? "categoria_ausente"
    : !previous.dimensaoAssumida ? "dimensao_nao_cadastrada"
    : !prices.length ? "sem_concorrente"
    : !cenarioUsado ? "cotacao_indisponivel" : null;
  return paraTela(item, {
    market, dimensionUsed: previous.dimensaoAssumida, blockedBy, cenarios,
    detalheBloqueio: blockedBy === "cotacao_indisponivel" ? previous.bloqueioDetalhe : null,
    cenarioUsado: blockedBy ? null : cenarioUsado,
    verdict: !blockedBy && cenarioUsado
      ? priceVerdict({ targetPrice: cenarios[cenarioUsado].precoAlvo!, competitorPrices: prices, manualSelection: true })
      : null
  });
}
