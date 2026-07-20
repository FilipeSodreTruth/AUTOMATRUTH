// Divide os produtos SELECIONADOS nos grupos que o dialogo "Enviar pro ERP"
// mostra. Funcao pura (sem React) para o motor de exportacao e os testes usarem
// a MESMA regra.
//
// Por que os grupos existem:
// - variacao: nunca e enviada sozinha. O POST do pai ja monta payload.variacoes
//   com todas as variacoes daquele SKU, entao selecionar a variacao nao muda nada
//   (antes ela era contada como "nao esta pronta e sera ignorada" — falso).
// - proibido: fora do envio nos DOIS modos.
// - incompleto: sem descricao gerada. So vai no "Publicar mesmo assim", e chega
//   no ERP com REVISAR no nome (ver buildBlingProductPayload/buildOlistProductPayload).

export type SendPlanProduct = {
  id: string;
  status?: string | null;
  relationType?: string | null;
  sku?: string | null;
  parentSku?: string | null;
};

export type SendPlan = {
  completos: string[];
  incompletos: string[];
  variacoes: string[];  // variacoes com um pai no lote (as que de fato viajam)
  bloqueados: string[];
};

export function buildSendPlan(
  selectedIds: string[],
  products: SendPlanProduct[],
  exportableIds: Set<string>
): SendPlan {
  const byId = new Map(products.map((p) => [p.id, p]));
  const bloqueados = selectedIds.filter((id) => byId.get(id)?.status === "prohibited");
  const bloqueadosSet = new Set(bloqueados);
  const variacaoIds = selectedIds.filter(
    (id) => byId.get(id)?.relationType === "variation" && !bloqueadosSet.has(id)
  );
  const variacaoSet = new Set(variacaoIds);
  const paiIds = selectedIds.filter((id) => !variacaoSet.has(id) && !bloqueadosSet.has(id));

  // So conta a variacao cujo pai esta no lote — senao ela nao viaja mesmo.
  const skusEnviados = new Set(
    paiIds.map((id) => byId.get(id)?.sku).filter((sku): sku is string => Boolean(sku))
  );
  const variacoes = variacaoIds.filter((id) => {
    const parentSku = byId.get(id)?.parentSku;
    return Boolean(parentSku && skusEnviados.has(parentSku));
  });

  return {
    completos: paiIds.filter((id) => exportableIds.has(id)),
    incompletos: paiIds.filter((id) => !exportableIds.has(id)),
    variacoes,
    bloqueados
  };
}
