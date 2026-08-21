// Termo de busca a partir do nome da planilha. Espelha `termoDeBusca` de
// scripts/ml-search-parse.mjs, que o robô usa - o servidor precisa do mesmo
// resultado para mostrar na tela o que foi realmente buscado.
//
// GRADE DE FORNECEDOR NAO E TERMO DE BUSCA. Medido em 2026-08-21 na mesma frase:
//   "vestido alca viscolycra com babado 10-12-14" -> 43 de 48 anuncios INFANTIS
//   "vestido alca viscolycra com babado"          -> 0 de 47
// O "10-12-14" e a grade da planilha; o ML le como tamanho infantil e devolve
// outro mercado. Sequencia de tamanho sai; numero solto fica, porque pode ser
// parte do nome ("Kit 3", "UV 50+", "M170").

const GRADE_NUMERICA = /\b\d{1,3}\s*[-/]\s*\d{1,3}(?:\s*[-/]\s*\d{1,3})*\b/g;
const GRADE_LETRA = /\b(?:pp|p|m|g|gg|xg|xgg)(?:\s*[-/]\s*(?:pp|p|m|g|gg|xg|xgg))+\b/gi;

export function termoDeBusca(nome: string | null | undefined): string {
  const limpo = String(nome ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(GRADE_NUMERICA, " ")
    .replace(GRADE_LETRA, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  // Nome que era SO grade nao pode virar busca vazia.
  return limpo || String(nome ?? "").trim().toLowerCase();
}
