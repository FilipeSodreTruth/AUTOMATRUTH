// Planilha da varredura de mercado: NOME + CUSTO, e so.
//
// Diferente do estudo de catalogo (parseOpportunityCatalogCsv), que exige codigo,
// marca, segmento, tecido e pagina do PDF. Aqui o insumo e o que o comprador tem
// na mao antes de decidir a compra: o nome do produto e quanto custa. Reusa o
// leitor de linhas CSV do catalogo - o dialeto (aspas, CRLF) e o mesmo.

import { parseCsvRows } from "./catalog";

export type ScanProduct = {
  name: string;
  cost: number;
  /** Codigo interno do fornecedor, opcional - so pra o operador se achar. */
  code: string;
};

const ALIAS_NOME = ["nome", "produto", "nomedoproduto", "nomeproduto", "descricao", "titulo"];
const ALIAS_CUSTO = ["custo", "custounitario", "preco", "precodecusto", "valor", "custor$"];
const ALIAS_CODIGO = ["codigo", "cod", "sku", "referencia", "ref"];

function chave(valor: string) {
  return valor
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9$]/g, "");
}

// "R$ 1.234,56" -> 1234.56. O separador decimal em planilha brasileira e a
// virgula; o ponto e milhar. Tratar ao contrario transformaria R$ 1.234 em
// R$ 1,23 - erro que passaria despercebido porque o numero continua plausivel.
export function parseCusto(valor: string): number | null {
  const limpo = String(valor ?? "").replace(/[^\d.,-]/g, "").trim();
  if (!limpo) return null;
  const temVirgula = limpo.includes(",");
  const normalizado = temVirgula ? limpo.replace(/\./g, "").replace(",", ".") : limpo;
  const numero = Number(normalizado);
  return Number.isFinite(numero) && numero > 0 ? numero : null;
}

export type ScanCsvResult = {
  products: ScanProduct[];
  /** Linhas descartadas, com o motivo - a tela mostra em vez de sumir com elas. */
  skipped: Array<{ line: number; reason: "sem_nome" | "sem_custo" }>;
};

export function parseScanCsv(text: string): ScanCsvResult {
  const rows = parseCsvRows(text);
  const [header, ...data] = rows;
  if (!header) return { products: [], skipped: [] };

  const indices = new Map<string, number>();
  header.forEach((coluna, indice) => indices.set(chave(coluna), indice));
  const acharColuna = (aliases: string[]) => {
    for (const alias of aliases) {
      const indice = indices.get(alias);
      if (indice !== undefined) return indice;
    }
    return -1;
  };

  const colNome = acharColuna(ALIAS_NOME);
  const colCusto = acharColuna(ALIAS_CUSTO);
  const colCodigo = acharColuna(ALIAS_CODIGO);

  const products: ScanProduct[] = [];
  const skipped: ScanCsvResult["skipped"] = [];

  data.forEach((row, indice) => {
    const linha = indice + 2; // +1 do cabecalho, +1 porque planilha conta do 1
    if (row.every((celula) => !String(celula ?? "").trim())) return; // linha vazia

    const name = colNome >= 0 ? String(row[colNome] ?? "").trim() : "";
    const cost = colCusto >= 0 ? parseCusto(String(row[colCusto] ?? "")) : null;

    if (!name) { skipped.push({ line: linha, reason: "sem_nome" }); return; }
    // Sem custo nao ha preco-alvo, e sem preco-alvo nao ha veredito. Melhor
    // recusar na importacao, onde o operador ve e corrige, do que deixar entrar
    // e virar "sem veredito" no fim da analise.
    if (cost === null) { skipped.push({ line: linha, reason: "sem_custo" }); return; }

    products.push({ name, cost, code: colCodigo >= 0 ? String(row[colCodigo] ?? "").trim() : "" });
  });

  return { products, skipped };
}
