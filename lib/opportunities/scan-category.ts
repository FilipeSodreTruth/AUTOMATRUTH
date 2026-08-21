// Categoria do Mercado Livre sugerida pelo NOME do produto, para a varredura de
// mercado. Usa o domain_discovery oficial - um dos poucos endpoints de busca que
// esta aplicacao ainda pode chamar (/sites/MLB/search e /items/{id} respondem 403).
//
// ATENCAO ao usar: o ranking do domain_discovery e ruim. "kit de frascos para
// viagem" devolveu, nesta ordem, "Organizadores de Malas" (certo), "Aguas
// Minerais" e "Refrigerantes". Pegamos so o PRIMEIRO resultado e marcamos como
// "suggested" - nunca como confirmado. Categoria errada vira frete errado, e a
// tela mostra a dimensao assumida justamente pra esse erro ficar visivel.

import { meliFetchCached } from "@/lib/meli-client";

export type SuggestedCategory = {
  categoryId: string;
  categoryName: string;
  domainName: string | null;
};

type DomainDiscoveryRow = {
  category_id?: unknown;
  category_name?: unknown;
  domain_name?: unknown;
};

export async function suggestMlCategory(nome: string): Promise<SuggestedCategory | null> {
  const termo = String(nome ?? "").trim();
  if (!termo) return null;

  // Cache de 1h: numa rodada de 100 produtos e comum repetir termo parecido, e a
  // categoria de um nome nao muda de um minuto pro outro.
  const response = await meliFetchCached<DomainDiscoveryRow[]>(
    "/sites/MLB/domain_discovery/search",
    { query: { limit: 1, q: termo } },
    60 * 60_000
  ).catch(() => null);

  if (!response?.ok || !Array.isArray(response.body)) return null;
  const primeira = response.body[0];
  const categoryId = String(primeira?.category_id ?? "").trim();
  if (!categoryId) return null;

  return {
    categoryId,
    categoryName: String(primeira?.category_name ?? "").trim(),
    domainName: primeira?.domain_name ? String(primeira.domain_name) : null
  };
}
