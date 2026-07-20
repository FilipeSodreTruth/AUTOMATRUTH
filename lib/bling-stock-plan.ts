// Decide QUEM recebe saldo de estoque no Bling depois de criar/atualizar um produto.
//
// A regra existe porque no Bling o estoque de um produto com variacoes mora em CADA
// VARIACAO (o pai "formato V" so soma). O envio antigo fazia o oposto: aplicava o
// estoque da planilha no id do PAI e nunca tocava nas variacoes — resultado, produto
// com variacao chegava zerado no Bling.
//
// Funcao pura: a rota resolve os ids no Bling e passa aqui.

export type StockTarget = { blingId: number; quantidade: number; label: string };

export type StockVariation = {
  name: string;
  sku?: string | null;
  stock?: number | null;
  /** id da variacao no Bling (resolvido por SKU ou pelo atributo). */
  blingId?: number | null;
};

export function planBlingStock(opts: {
  parentBlingId?: number | null;
  parentName: string;
  parentStock?: number | null;
  variations: StockVariation[];
}): StockTarget[] {
  const temEstoque = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

  // Sem variacoes: o saldo e do proprio produto.
  if (!opts.variations.length) {
    if (!opts.parentBlingId || !temEstoque(opts.parentStock)) return [];
    return [{ blingId: opts.parentBlingId, quantidade: opts.parentStock, label: opts.parentName }];
  }

  // Com variacoes: uma linha por variacao que tenha id no Bling E saldo na planilha.
  // O pai NAO entra — no Bling o saldo dele e a soma das variacoes.
  const out: StockTarget[] = [];
  for (const v of opts.variations) {
    if (!v.blingId || !temEstoque(v.stock)) continue;
    out.push({ blingId: v.blingId, quantidade: v.stock, label: v.name });
  }
  return out;
}
