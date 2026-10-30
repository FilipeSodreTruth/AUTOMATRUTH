// Tipo de relacao do produto (coluna "Tipo de Produto" da planilha): produto
// avulso, pai de grade ou variacao. Fonte UNICA de verdade - antes existiam
// duas copias divergentes de normalizeRelationType (curation-engine e
// SpreadsheetImportForm), ambas gravando no banco qualquer texto que a planilha
// mandasse. Resultado: 24 valores distintos, 1.764 produtos com lixo
// ("desconhecido", categoria como "MOTOR"/"FREIO", "Variacao" com acento
// quebrado). Ver docs/superpowers/specs/2026-08-24-relationtype-confiavel-na-importacao-design.md.
export type RelationType = "parent" | "variation" | "simple";

// Chave = texto sem acento, em minusculas. Cobre o que o VariationBuilder
// escreve ("Produto Principal"/"Variação") e o que os clientes digitam na mao.
const POR_TEXTO: Record<string, RelationType> = {
  "produto simples": "simple",
  simples: "simple",
  simple: "simple",
  "produto principal": "parent",
  "produto pai": "parent",
  pai: "parent",
  parent: "parent",
  variacao: "variation",
  variation: "variation",
  variante: "variation"
};

// Devolve null quando o valor NAO e um tipo valido - inclusive celula vazia.
// Nao existe default silencioso: quem chama decide se recusa ou pergunta. Foi o
// default silencioso ("desconhecido", ou o texto cru) que deixou 249 produtos
// marcados como pai sem ter variacao nenhuma, travando o codigo de barra.
export function normalizeRelationType(value: unknown): RelationType | null {
  const texto = String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
  return POR_TEXTO[texto] ?? null;
}

export function relationTypeLabels() {
  return ["Produto Simples", "Produto Principal", "Variação"];
}

export type LinhaRelacao = {
  /** Numero da linha na planilha, como o operador ve (cabecalho = 1). */
  linha: number;
  sku: string;
  /** Texto cru da coluna "Tipo de Produto", pra citar no erro. */
  tipo: unknown;
  /** SKU do pai, quando a linha e variacao. */
  parentSku: string;
};

// Valida a planilha INTEIRA de uma vez - e o unico momento em que da pra saber
// se um "Produto Principal" tem variacao, porque as filhas sao outras linhas do
// mesmo arquivo. Devolve lista de erros em pt-BR; vazia = planilha ok.
export function validarRelacoes(linhas: LinhaRelacao[]): string[] {
  const erros: string[] = [];

  const invalidas = linhas.filter((l) => normalizeRelationType(l.tipo) === null);
  if (invalidas.length) {
    const vazias = invalidas.filter((l) => String(l.tipo ?? "").trim() === "");
    const escritas = invalidas.filter((l) => String(l.tipo ?? "").trim() !== "");
    if (vazias.length) {
      erros.push(
        `Coluna "Tipo de Produto" em branco em ${vazias.length} linha(s): ${listarLinhas(vazias)}. ` +
          `Preencha com ${relationTypeLabels().join(", ")}.`
      );
    }
    if (escritas.length) {
      const valores = [...new Set(escritas.map((l) => `"${String(l.tipo).trim()}"`))].slice(0, 5).join(", ");
      erros.push(
        `Coluna "Tipo de Produto" com valor invalido (${valores}) em ${escritas.length} linha(s): ${listarLinhas(escritas)}. ` +
          `Os unicos valores aceitos sao ${relationTypeLabels().join(", ")}.`
      );
    }
  }

  // Pai sem filha: so vale conferir quando a linha tem SKU (sem SKU nenhuma
  // variacao teria como apontar pra ela - o erro ai e a falta do SKU).
  const skusComVariacao = new Set(
    linhas.filter((l) => normalizeRelationType(l.tipo) === "variation" && l.parentSku).map((l) => l.parentSku)
  );
  const paisSemFilha = linhas.filter(
    (l) => normalizeRelationType(l.tipo) === "parent" && (!l.sku || !skusComVariacao.has(l.sku))
  );
  if (paisSemFilha.length) {
    erros.push(
      `${paisSemFilha.length} produto(s) marcados como "Produto Principal" nao tem nenhuma variacao na planilha: ` +
        `${listarLinhas(paisSemFilha)}. Produto principal existe pra agrupar variacoes - se o produto e vendido ` +
        `sozinho, troque para "Produto Simples"; se tem variacoes, inclua as linhas delas com o SKU do pai na coluna CodigoPai.`
    );
  }

  return erros;
}

function listarLinhas(linhas: LinhaRelacao[]) {
  const numeros = linhas.map((l) => l.linha);
  const mostradas = numeros.slice(0, 10).join(", ");
  return numeros.length > 10 ? `${mostradas} e mais ${numeros.length - 10}` : mostradas;
}

// Variacao aponta pro pai por parentSku (string, sem FK) - trocar o SKU de um pai
// orfanava todas as filhas em silencio (o export Bling/Olist, a precificacao e a
// aprovacao buscam as variacoes por `parentSku == pai.sku`). Roda no MESMO
// $transaction do update do SKU. Vale pelas duas portas de troca de SKU: a
// planilha (sheet-sync) e a edicao celula-a-celula ([id]/sheet-data).
// Nao viramos parentSku em FK: a string e lida em dezenas de consultas e a
// cascata resolve o caso real (ver docs/superpowers/specs/
// 2026-09-17-identidade-produto-planilha-design.md).
export async function renomearParentSkuDasVariacoes(
  database: { productReview: { updateMany: (args: any) => Promise<unknown> } },
  projectId: string,
  skuAntigo: string | null | undefined,
  skuNovo: string | null | undefined
) {
  const antigo = String(skuAntigo ?? "").trim();
  const novo = String(skuNovo ?? "").trim();
  if (!antigo || !novo || antigo === novo) return;
  await database.productReview.updateMany({
    where: { projectId, parentSku: antigo },
    data: { parentSku: novo }
  });
}
