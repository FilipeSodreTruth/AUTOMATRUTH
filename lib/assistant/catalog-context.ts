import { countBlingProducts, type CountOptions, type BlingCatalogCount } from "./catalog-count";
import type { AssistantContext } from "./access";

export type CatalogStatus = "current" | "all" | "active" | "inactive" | "excluded";
export type CatalogKind = "products" | "all" | "simple" | "parents" | "variations";
const criteria = { current: 1, all: 5, active: 2, inactive: 3, excluded: 4 } as const;
const kinds = { products: "P", all: "T", simple: "PS", parents: "C", variations: "V" } as const;

/** Keep the requested total, and give the model measured context to explain it. */
export async function countCatalogWithContext(
  context: AssistantContext,
  input: { status?: CatalogStatus; kind?: CatalogKind },
  options: CountOptions & {count?:typeof countBlingProducts} = {},
) {
  const countProducts=options.count??countBlingProducts;
  const status = input.status ?? "current", kind = input.kind ?? "products";
  // Shared budget: supplementary counts must leave time for the model's answer.
  const signal = AbortSignal.any([
    ...(options.signal ? [options.signal] : []),
    AbortSignal.timeout(45000),
  ]);
  const counts = new Map<CatalogStatus, BlingCatalogCount>();
  const primary = await countProducts(context, {
    criterion: criteria[status], type: kinds[kind],
  }, { ...options, signal });
  counts.set(status, primary);
  if (primary.complete) {
    for (const next of ["current", "excluded", "all"] as const) {
      if (counts.has(next)) continue;
      if (signal.aborted) break;
      // The primitive paces each count; also pace the boundary between counts.
      await new Promise<void>((resolve) => setTimeout(resolve, 400));
      if (signal.aborted) break;
      const count = await countProducts(context, {
        criterion: criteria[next], type: kinds[kind],
      }, { ...options, signal });
      counts.set(next, count);
      if (!count.complete) break;
    }
  }
  options.signal?.throwIfAborted();
  const unavailable = {
    total: null, complete: false,
    note: "Recorte complementar não verificado; não representa zero.",
  };
  const current = counts.get("current"), excluded = counts.get("excluded"), all = counts.get("all");
  const verified = current?.complete && excluded?.complete && all?.complete;
  const difference = verified ? all.total! - current.total! : null;
  return {
    ...primary,
    filters: { status, kind },
    statusBreakdown: {
      current: current ?? unavailable,
      excluded: excluded ?? unavailable,
      all: all ?? unavailable,
    },
    reconciliation: verified ? {
      consistent: difference === excluded.total,
      difference,
      note: "Mesma conta e mesmo tipo em todos os recortes. Consultas sequenciais, sem fotografia atômica. Últimos incluídos não deve ser chamado de ativos sem consultar esse filtro.",
    } : null,
    interpretation: "O total principal corresponde aos filtros solicitados. Use os recortes completos para explicar a diferença entre a listagem atual e todos os estados. Não atribua a diferença aos excluídos se a reconciliação estiver ausente ou inconsistente. Não misture variações individuais, pais e produtos simples, nem totais locais e remotos.",
  };
}
