// Peso e dimensao TIPICOS por categoria do Mercado Livre, para estimar o frete de
// produto que ainda nao existe no catalogo.
//
// Por que isto existe: a cotacao oficial do ML exige dimensao (missingInputContext
// em ml-pricing-scenarios.ts) e nao tem fallback local. A planilha de sourcing traz
// so nome e custo - sao produtos que o cliente ainda esta avaliando comprar, entao
// peso real nao existe em lugar nenhum. Sem esta tabela nao ha preco-alvo, e sem
// preco-alvo nao ha veredito de competitividade.
//
// RISCO ACEITO (decisao do Filipe, 2026-08-20): a categoria vem da sugestao
// automatica do ML, que erra - "kit de frascos para viagem" devolveu "Aguas
// Minerais" na 2a posicao. Categoria errada aqui vira frete errado sem barulho.
// Por isso duas travas: categoria sem dimensao cadastrada NAO recebe um chute
// global (devolve null, o produto fica sem veredito e aparece pra revisao), e a
// dimensao usada e devolvida junto do resultado para a tela exibir - erro grosseiro
// de categoria fica visivel em vez de silencioso.
//
// ponytail: tabela em codigo, editar exige deploy. Vira tabela no banco se a
// manutencao ficar frequente o bastante pra incomodar.

import type { MlPackageDimensions } from "@/lib/ml-package-dimensions";

export type CategoryDimension = MlPackageDimensions & {
  /** Nome da categoria, so para leitura humana na tela e na revisao da tabela. */
  label: string;
};

// Cadastro deliberadamente CURTO. Preenchemos so o que foi observado de verdade;
// completar por palpite espalharia o erro que a nota de risco acima descreve.
// Para adicionar: pegue o categoryId que o app ja mostra no painel do produto,
// pese uma unidade embalada e meca a caixa.
export const DIMENSOES_POR_CATEGORIA: Record<string, CategoryDimension> = {
  MLB269582: { label: "Organizadores de Malas", weightG: 300, heightCm: 8, widthCm: 20, lengthCm: 25 }
};

/**
 * Dimensao tipica da categoria, ou null quando ela nao esta cadastrada.
 *
 * Devolver null e proposital: sem cadastro o produto fica SEM veredito e vai pra
 * revisao. Um default global ("todo produto pesa 300g") daria veredito pra tudo e
 * estaria errado em silencio na maioria - exatamente o modo de falha que esta
 * feature nao pode ter.
 */
export function dimensionForCategory(
  categoryId: string | null | undefined
): CategoryDimension | null {
  const id = String(categoryId ?? "").trim();
  if (!id) return null;
  return DIMENSOES_POR_CATEGORIA[id] ?? null;
}

/** Categorias sem dimensao cadastrada, para a tela pedir o cadastro em lote. */
export function missingDimensionCategories(
  categoryIds: readonly (string | null | undefined)[]
): string[] {
  const faltando = new Set<string>();
  for (const id of categoryIds) {
    const limpo = String(id ?? "").trim();
    if (limpo && !DIMENSOES_POR_CATEGORIA[limpo]) faltando.add(limpo);
  }
  return [...faltando];
}
