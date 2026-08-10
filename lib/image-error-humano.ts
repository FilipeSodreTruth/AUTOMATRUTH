// Traduz o `imageGenError` cru (gravado pelo worker de cards ou pelo robo de
// fotos) na causa REAL e na acao que resolve. Antes disto a UI mostrava sempre
// o mesmo texto ("produtos licenciados, Harry Potter/Disney") para QUALQUER
// erro — o que mandou o dono investigar credito quando o problema era outro.
// Helper puro: sem I/O, testado isoladamente (tests/image-error-humano.test.ts).

export type ImageErrorTipo =
  | "config"      // a API recusou um PARAMETRO nosso (falha global, nao do produto)
  | "sexual"      // moderacao marcou conteudo sensivel (moda intima, corpo)
  | "safety"      // moderacao recusou sem dizer a categoria
  | "referencia"  // nenhuma foto de referencia pode ser baixada
  | "cota"        // conta sem credito ou no teto de gasto
  | "credencial"  // chave invalida/sem permissao
  | "desconhecido";

export type ImageErrorHumano = {
  tipo: ImageErrorTipo;
  causa: string;
  oQueFazer: string;
};

const FOTOS_PROPRIAS = 'Se preferir resolver agora, use o modo "Já tenho minhas fotos" (acima) e suba as fotos reais do produto.';

export function explicarImageGenError(raw: string | null | undefined): ImageErrorHumano | null {
  const texto = String(raw ?? "").trim();
  if (!texto) return null;

  // Ordem importa: do sinal mais especifico para o mais generico.

  // ANTES de tudo: parametro recusado pela API. Mandamos um campo chamado
  // `moderation`, entao a recusa DELE traz a palavra "moderation" na mensagem e
  // cairia no ramo safety la embaixo - dizendo ao dono que o produto dele e
  // licenciado quando na verdade a geracao esta quebrada para TODOS os produtos.
  if (/unknown parameter|unsupported parameter|unrecognized (request )?argument|invalid_request_error.*parameter/i.test(texto)) {
    return {
      tipo: "config",
      causa: "A API da OpenAI recusou um parâmetro que o sistema envia. Isso não tem nada a ver com este produto — afeta a geração de todos.",
      oQueFazer: "Avise o administrador: é ajuste de configuração do worker, não adianta trocar foto nem tentar de novo.",
    };
  }

  // A OpenAI lista as categorias em safety_violations=[...]; pode vir mais de uma.
  if (/safety_violations\s*=\s*\[[^\]]*sexual/i.test(texto)) {
    return {
      tipo: "sexual",
      causa:
        "A OpenAI classificou a foto de referência como conteúdo sensível. Isso acontece com moda íntima, moda praia e qualquer foto em que apareça bastante o corpo da modelo — mesmo sendo foto de catálogo.",
      oQueFazer:
        "Troque a foto de referência por uma em que apareça só a peça (sem modelo vestindo) e mande gerar de novo. " +
        FOTOS_PROPRIAS,
    };
  }

  if (/insufficient_quota|no credits remaining|exceeded your current quota|billing hard limit|quota|sem cr[ée]dito/i.test(texto)) {
    return {
      tipo: "cota",
      causa: "A conta da OpenAI usada por este time está sem crédito ou bateu o teto de gasto.",
      oQueFazer: "Não é problema do produto: avise o administrador para liberar o limite da conta e mande gerar de novo.",
    };
  }

  // ANTES de credencial: o erro cru de download traz o status do SITE da foto
  // ("Falha ao baixar a referencia (403)."), que nao tem relacao com a chave da
  // OpenAI. Por isso o teste de referencia vem primeiro e o de credencial exige
  // o status ancorado no prefixo "OpenAI <status>:" que o worker escreve.
  if (/refer[êe]ncia|referencia|nao foi possivel baixar|não foi possível baixar/i.test(texto)) {
    return {
      tipo: "referencia",
      causa: "Nenhuma das fotos de referência pôde ser baixada — o site onde elas estão bloqueia o nosso servidor.",
      oQueFazer: "Escolha outra foto de referência para este produto. " + FOTOS_PROPRIAS,
    };
  }

  if (/OpenAI (401|403)\b|incorrect api key|invalid api key|invalid_api_key|permission/i.test(texto)) {
    return {
      tipo: "credencial",
      causa: "A chave da OpenAI deste time está inválida ou sem permissão para gerar imagens.",
      oQueFazer: "Não é problema do produto: avise o administrador para conferir a chave do time no servidor.",
    };
  }

  // `moderation_blocked` (o code da OpenAI) e nao `moderation` solto: solto ele
  // casaria com a recusa do NOSSO parametro `moderation` — ver o ramo config.
  if (/safety|moderation_blocked|content[\s_-]?(policy|filter)|pol[íi]tica de conte[úu]do/i.test(texto)) {
    return {
      tipo: "safety",
      causa:
        "A OpenAI recusou a geração por política de conteúdo, sem detalhar o motivo. As causas mais comuns são marca/personagem licenciado (Harry Potter, Disney) e foto considerada sensível.",
      oQueFazer: "Tente outra foto de referência. Se o produto for de marca licenciada, a IA não vai gerar: " + FOTOS_PROPRIAS,
    };
  }

  return {
    tipo: "desconhecido",
    causa: "A geração falhou por um erro que ainda não sabemos classificar (o texto técnico está acima).",
    oQueFazer: "Tente gerar de novo. Se repetir, mostre este erro ao administrador. " + FOTOS_PROPRIAS,
  };
}
