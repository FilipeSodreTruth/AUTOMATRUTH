// A rodada de varredura inteira em CSV: produto, custo, preco-alvo e veredito nos
// quatro cenarios de anuncio, o top 3 de quem mais vende e o motivo de quem ficou
// sem veredito.
//
// Funcao PURA sobre o JSON ja gravado em SourcingBatch.competitivenessJson -
// baixar a planilha nao dispara cotacao nenhuma. Espelha lib/sheet-csv.ts:
// delimitador ";" e decimal com virgula, que e o que o Excel BR abre sem
// dialogo de importacao.
//
// A linha do produto bloqueado NAO some: sai com nome e custo, precos vazios e o
// motivo na ultima coluna. E a mesma regra da tela - ausencia fica visivel.

type Vendas = { piso: number; aproximado: boolean };

type AnuncioGravado = {
  titulo: string;
  preco: number;
  permalink: string;
  vendedor: string | null;
  vendas: Vendas | null;
  naFaixa: boolean;
};

type CenarioGravado = {
  precoAlvo: number | null;
  veredito: string | null;
  motivos: string[];
  indisponivelPor: string | null;
};

type ProdutoGravado = {
  nome: string;
  codigo: string | null;
  custo: number | null;
  bloqueio: string | null;
  bloqueioDetalhe: string | null;
  cenarioUsado?: string | null;
  cenarios: Record<string, CenarioGravado> | undefined;
  mercado: { min: number | null; mediana: number | null; max: number | null } | null;
  anuncios: AnuncioGravado[];
  selecaoManual?: boolean;
};

export type VereditoGravado = { produtos: ProdutoGravado[] };

const CENARIOS_DA_PLANILHA = [
  { chave: "classico_comprador", rotulo: "Clássico sem frete grátis" },
  { chave: "classico_gratis", rotulo: "Clássico com frete grátis" },
  { chave: "premium_comprador", rotulo: "Premium sem frete grátis" },
  { chave: "premium_gratis", rotulo: "Premium com frete grátis" }
] as const;

// Rotulos proprios da planilha: a tela usa Chip com tom e icone, aqui e texto de
// celula. Manter separado evita a planilha herdar mudanca visual da tela.
const VEREDITO: Record<string, string> = {
  muito_competitivo: "Muito competitivo",
  competitivo: "Competitivo",
  nao_competitivo: "Não competitivo",
  sem_dados: "Sem dados"
};

const BLOQUEIO: Record<string, string> = {
  custo_ausente: "Custo ausente na planilha",
  categoria_ausente: "Categoria não definida",
  dimensao_nao_cadastrada: "Categoria sem peso/dimensão cadastrados",
  cotacao_indisponivel: "Cotação oficial indisponível",
  sem_concorrente: "Nenhum concorrente capturado"
};

export const COLUNAS_DA_PLANILHA = [
  "#", "Produto", "SKU", "Custo",
  ...CENARIOS_DA_PLANILHA.flatMap((c) => [c.rotulo, `${c.rotulo} · veredito`]),
  "Mercado mínimo", "Mercado mediana", "Mercado máximo", "Anúncios na faixa",
  "Top 1 preço", "Top 1 vendedor", "Top 1 link",
  "Top 2 preço", "Top 2 vendedor", "Top 2 link",
  "Top 3 preço", "Top 3 vendedor", "Top 3 link",
  "Observação"
] as const;

const dinheiro = (valor: number | null | undefined) =>
  typeof valor === "number" && Number.isFinite(valor) ? valor.toFixed(2).replace(".", ",") : "";

// Escapa uma celula CSV: aspas se contiver ; " ou quebra de linha.
function csvCell(v: string): string {
  return /[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

// Mesma ordenacao do bloco "Os que mais vendem" da tela: so quem entrou na faixa,
// por quantidade vendida decrescente. Planilha e tela mostram o mesmo top.
function topTres(anuncios: AnuncioGravado[]): Array<AnuncioGravado | null> {
  const naFaixa = (anuncios ?? []).filter((a) => a.naFaixa);
  const porVendas = [...naFaixa].sort((a, b) => (b.vendas?.piso ?? 0) - (a.vendas?.piso ?? 0));
  return [0, 1, 2].map((i) => porVendas[i] ?? null);
}

function observacao(produto: ProdutoGravado): string {
  if (produto.bloqueio) {
    const rotulo = produto.selecaoManual && produto.bloqueio === "sem_concorrente"
      ? "Nenhum anúncio selecionado para comparar" : BLOQUEIO[produto.bloqueio] ?? "Sem veredito";
    return produto.bloqueioDetalhe ? `${rotulo}: ${produto.bloqueioDetalhe}` : rotulo;
  }
  if (!produto.cenarios) {
    return "Rodada calculada antes dos quatro cenários — recalcule para gerar a planilha";
  }
  const cenarioUsado = produto.cenarioUsado ?? "classico_comprador";
  const base = produto.cenarios[cenarioUsado] ?? produto.cenarios.classico_comprador ?? produto.cenarios.classico_gratis;
  if (!base) {
    return "Rodada calculada antes dos quatro cenários — recalcule para gerar a planilha";
  }
  if (produto.selecaoManual) {
    const total = produto.anuncios.filter(a => a.naFaixa).length;
    return `Comparação manual: ${total} anúncio(s) selecionado(s)${total < 5 ? " — amostra pequena" : ""}`;
  }
  if (base.veredito === "sem_dados") {
    const naFaixa = (produto.anuncios ?? []).filter((a) => a.naFaixa).length;
    return `Amostra insuficiente: só ${naFaixa} de ${(produto.anuncios ?? []).length} anúncios comparáveis`;
  }
  return "";
}

export function vereditoParaCsv(dados: VereditoGravado): string {
  const linhas = (dados.produtos ?? []).map((produto, indice) => {
    const top = topTres(produto.anuncios ?? []);
    const celulas = [
      String(indice + 1),
      produto.nome ?? "",
      produto.codigo ?? "",
      dinheiro(produto.custo),
      ...CENARIOS_DA_PLANILHA.flatMap((c) => {
        const cenario = produto.cenarios?.[c.chave];
        return [
          dinheiro(cenario?.precoAlvo),
          cenario?.veredito ? VEREDITO[cenario.veredito] ?? cenario.veredito : ""
        ];
      }),
      dinheiro(produto.mercado?.min),
      dinheiro(produto.mercado?.mediana),
      dinheiro(produto.mercado?.max),
      String((produto.anuncios ?? []).filter((a) => a.naFaixa).length),
      ...top.flatMap((a) => [dinheiro(a?.preco), a?.vendedor ?? "", a?.permalink ?? ""]),
      observacao(produto)
    ];
    return celulas.map(csvCell).join(";");
  });

  return [COLUNAS_DA_PLANILHA.map(csvCell).join(";"), ...linhas].join("\r\n");
}
