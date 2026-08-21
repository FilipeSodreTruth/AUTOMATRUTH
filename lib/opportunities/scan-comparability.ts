// Filtra anuncio que NAO e comparavel com o produto da planilha.
//
// Problema real, visto na primeira rodada do Filipe:
//   "BABY LOOK VISCOLYCRA 10-12-14" (peca avulsa) trouxe "Kit 6 Blusa Baby Look"
//   a R$77,30 - que sao R$12,88 por peca. Comparar preco de unidade com preco de
//   kit nao e comparacao, e a faixa inteira fica errada.
//   "VESTIDO ... COM PREGAS" trouxe "Jardineira Suspensorio Salopete" - outra peca.
//   "VESTIDO MANGA ..." trouxe "Vestido Infantil" - outro publico.
//
// Por que nao usar classifyComparable direto: ele exige PERFIL CONFIRMADO por
// humano (codigo, familia, publico, grade) e devolve `invalid_confirmed_profile`
// quando falta qualquer coisa. Na varredura o insumo e so o nome da planilha,
// entao aqui a comparacao e nome-do-produto x titulo-do-anuncio, reusando o
// vocabulario dele.
//
// REGRA DE OURO: so exclui em CONFLITO EXPLICITO, quando os dois lados declaram
// coisas incompativeis. Sinal ausente nunca exclui - sem perfil confirmado, ser
// rigoroso esvaziaria a amostra e o produto ficaria "sem dados" no lugar de ter
// uma faixa util.

import {
  FABRICS, KIT, USED, audience, explicitPlus, explicitRegular, garmentFamilies, hasAny, tokenize
} from "./comparables";

export type MotivoExclusao =
  | "kit_vs_unidade"
  | "unidade_vs_kit"
  | "familia_diferente"
  | "publico_diferente"
  | "grade_diferente"
  | "tecido_diferente"
  | "usado";

export type Comparabilidade = { comparavel: boolean; motivo: MotivoExclusao | null };

// "Kit 2", "3 pecas", "combo": o mesmo teste que classifyComparable usa, para o
// numero seguido de peca/unidade nao escapar.
const MULTIPLAS_UNIDADES = /\b(?:2|3|4|5|6|8|10|12)\s*(?:pecas|unidades|pares|un)\b/;

// "Kit2", "Kt3", "Combo2" COLADOS. A tokenizacao quebra por nao-alfanumerico,
// entao "Kit2" vira UM token ("kit2") que nao esta no set KIT - e o anuncio
// passava como peca avulsa. Caso real: "Kit2 Vestidos" entrou na faixa de um
// vestido unitario.
const KIT_COLADO = /\b(?:kit|kt|combo|pack|lote)\s*\d+\b/;

function ehKit(texto: string) {
  const t = tokenize(texto);
  return hasAny(t.set, KIT) || MULTIPLAS_UNIDADES.test(t.text) || KIT_COLADO.test(t.text);
}

export function compararComNome(nomeDoProduto: string, tituloDoAnuncio: string): Comparabilidade {
  const produto = tokenize(nomeDoProduto);
  const anuncio = tokenize(tituloDoAnuncio);

  if (hasAny(anuncio.set, USED)) return { comparavel: false, motivo: "usado" };

  // KIT x UNIDADE e a exclusao mais importante: o preco de um kit de 6 nao diz
  // nada sobre o preco de uma peca, e distorce a faixa nos dois sentidos.
  const produtoEhKit = ehKit(nomeDoProduto);
  const anuncioEhKit = ehKit(tituloDoAnuncio);
  if (!produtoEhKit && anuncioEhKit) return { comparavel: false, motivo: "kit_vs_unidade" };
  if (produtoEhKit && !anuncioEhKit) return { comparavel: false, motivo: "unidade_vs_kit" };

  // Familia da peca: vestido x jardineira, blusa x calca. So exclui quando os
  // DOIS lados declaram uma familia e elas diferem.
  const familiaProduto = garmentFamilies(produto);
  const familiaAnuncio = garmentFamilies(anuncio);
  if (familiaProduto.length === 1 && familiaAnuncio.length === 1 && familiaProduto[0] !== familiaAnuncio[0]) {
    return { comparavel: false, motivo: "familia_diferente" };
  }

  // Publico: infantil x adulto, feminino x masculino.
  const publicoProduto = audience(produto);
  const publicoAnuncio = audience(anuncio);
  const idadeConflita =
    publicoProduto.age !== "unknown" && publicoAnuncio.age !== "unknown" && publicoProduto.age !== publicoAnuncio.age;
  const generoConflita =
    publicoProduto.gender !== "unknown" && publicoAnuncio.gender !== "unknown" && publicoProduto.gender !== publicoAnuncio.gender;
  if (idadeConflita || generoConflita) return { comparavel: false, motivo: "publico_diferente" };

  // Grade. PLUS SIZE E SEMPRE DECLARADO: quem vende plus poe no titulo, porque e
  // o argumento de venda. Entao produto que NAO declara plus e regular, e anuncio
  // plus e outro mercado (outro preco, outro consumo de tecido). Por isso aqui a
  // ausencia no produto vale como "regular" - ao contrario das outras regras.
  // Caso real: um vestido viscolycra comum trouxe "Vestido Jubia Plus Size" e
  // "Roupa Feminina Plus Size" pra dentro da faixa.
  const plusProduto = explicitPlus(produto, true);
  const plusAnuncio = explicitPlus(anuncio, true);
  const regularProduto = explicitRegular(produto, true);
  const regularAnuncio = explicitRegular(anuncio, true);
  if ((plusProduto && regularAnuncio) || (!plusProduto && plusAnuncio)) {
    return { comparavel: false, motivo: "grade_diferente" };
  }
  void regularProduto;

  // Tecido: "viscolycra" (basico) x "tricoline"/"tule" (festa) sao segmentos e
  // precos completamente diferentes - na varredura real apareceram R$62 e R$396
  // no mesmo resultado de busca. So exclui quando os dois lados declaram tecido e
  // nao ha nenhum em comum.
  const tecidoProduto = produto.tokens.filter((t) => FABRICS.has(t));
  const tecidoAnuncio = anuncio.tokens.filter((t) => FABRICS.has(t));
  if (tecidoProduto.length && tecidoAnuncio.length &&
      !tecidoAnuncio.some((t) => tecidoProduto.includes(t))) {
    return { comparavel: false, motivo: "tecido_diferente" };
  }

  return { comparavel: true, motivo: null };
}

export const MOTIVO_LABEL: Record<MotivoExclusao, string> = {
  kit_vs_unidade: "é kit, e o produto é unidade",
  unidade_vs_kit: "é unidade, e o produto é kit",
  familia_diferente: "é outro tipo de peça",
  publico_diferente: "é para outro público",
  grade_diferente: "é de outra grade (plus/regular)",
  tecido_diferente: "é de outro tecido",
  usado: "é produto usado"
};
