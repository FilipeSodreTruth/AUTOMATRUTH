// Precos PUBLICOS de output (1024x1024), jun/2026 — confirmar com a usage real.
// GPT Image 2.6: calculadora oficial, 1024x1024, consultada em 2026-11-06.
// https://developers.openai.com/api/docs/guides/image-generation#calculating-costs
// Tokens de output: low=823, medium=1449, high=1756, xhigh=3122, max=7024; US$30/M.
const GPT_IMAGE_26_OUTPUT = { low: 0.02469, medium: 0.04347, high: 0.05268, xhigh: 0.09366, max: 0.21072 };

export const IMAGE_OUTPUT_USD: Record<string, Record<string, number>> = {
  "gpt-image-2.6-sunburst": GPT_IMAGE_26_OUTPUT,
  "gpt-image-2.6-flare": GPT_IMAGE_26_OUTPUT,
  "gpt-image-1-mini": { low: 0.005, medium: 0.011, high: 0.036 },
  "gpt-image-1.5": { low: 0.009, medium: 0.034, high: 0.133 },
  "gpt-image-2": { low: 0.006, medium: 0.053, high: 0.211 },
  // GPT Image 2.5: mesmo preco por token do gpt-image-2, mas gasta MENOS tokens por
  // nivel (medium = 439 tok x 1.756). Fonte: calculadora do guia image-generation (set/2026).
  "gpt-image-2.5-flare": { low: 0.006, medium: 0.013, high: 0.053, xhigh: 0.094, max: 0.211 },
  "gpt-image-2.5-sunburst": { low: 0.006, medium: 0.013, high: 0.053, xhigh: 0.094, max: 0.211 },
};

// Custo de input de UMA imagem de referencia (~$8/M tokens => ~$0.012/img 1024).
export const REFERENCE_INPUT_USD = 0.012;

export function estimateImageUsd(model: string, quality: string, withReference: boolean): number {
  const output = IMAGE_OUTPUT_USD[model]?.[quality] ?? 0;
  return output + (withReference ? REFERENCE_INPUT_USD : 0);
}

export function usdToBrl(usd: number, rate = 5.5): number {
  return usd * rate;
}

// Precos POR TOKEN medidos contra o painel da OpenAI nos dois dias FECHADOS em que
// temos os tres componentes de custo (image output + image input + text input):
//
//   19/08/2026 UTC: 430 fotos | US$ 28,81 -> US$ 0,0670/foto | output 26,25/M | input 5,17/M
//   23/08/2026 UTC: 287 fotos | US$ 19,66 -> US$ 0,0685/foto | output 27,28/M | input 5,16/M
//
// A tarifa abaixo e a media ponderada dos dois: erra 1,1% no dia 19 e -1,6% no dia 23.
// A tarifa de INPUT bate nos dois dias na segunda casa (5,17 x 5,16) - e a mais solida.
//
// NAO usar o "total" do cabecalho do painel para calibrar: ele cobre uma janela
// diferente da soma das barras (da 25% a menos que os tooltips diarios). So tooltip
// de dia FECHADO serve - dia em andamento aparece atrasado em relacao ao nosso ledger.
//
// ponytail: "input" e taxa MISTA (texto do prompt + imagem de referencia) porque o
// PaidImageLog guarda so o total de input; separar exigiria gravar input_tokens_details.
export const IMAGE_TOKEN_USD_PER_M: Record<string, { input: number; output: number }> = {
  "gpt-image-2": { input: 5.16, output: 26.66 },
  // ponytail: 2.5 herda a tarifa medida do gpt-image-2 (tabela publica identica: $5/$8/$30).
  // Recalibrar com dia FECHADO do painel depois que rodar em producao.
  "gpt-image-2.5-flare": { input: 5.16, output: 26.66 },
  "gpt-image-2.5-sunburst": { input: 5.16, output: 26.66 },
};

// Custo calculado a partir dos tokens: tarifa historica calibrada ou oficial do modelo.
// null = sem tarifa medida pro modelo ou sem tokens na resposta (usar a estimativa).
export function imageUsdFromTokens(
  model: string,
  usage: { input: number | null; output: number | null; inputText?: number | null; inputImage?: number | null } | null | undefined
): number | null {
  if (/^gpt-image-2\.6-(sunburst|flare)$/.test(model)) {
    if (!usage || usage.input == null || usage.output == null) return null;
    // Nao herda a tarifa mista calibrada de outros modelos. Sem a separacao,
    // assume todo input como imagem (teto conservador, nao custo exato).
    const detailed = usage.inputText != null && usage.inputImage != null && usage.inputText >= 0 && usage.inputImage >= 0 && usage.inputText + usage.inputImage === usage.input;
    const inputCost = detailed ? usage.inputText! * 5 + usage.inputImage! * 8 : usage.input * 8;
    return (inputCost + usage.output * 30) / 1_000_000;
  }
  const tarifa = IMAGE_TOKEN_USD_PER_M[model];
  if (!tarifa || !usage || usage.input == null || usage.output == null) return null;
  return (usage.input * tarifa.input + usage.output * tarifa.output) / 1_000_000;
}
