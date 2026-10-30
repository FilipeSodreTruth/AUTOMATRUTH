import { modeloDaTarefa, orcamentoTokens, PARAMS_RACIOCINIO } from "@/lib/ai-model";
// ===========================================================================
// EXTRACAO DE ESTILO de uma imagem de referencia (concorrente/qualquer nicho).
//
// Espelha lib/image-art-direction.ts: UMA chamada multimodal ao mesmo modelo
// de IA (OpenRouter) que LE a imagem de referencia e devolve um resumo textual
// curto de composicao/layout - NUNCA marca, logo ou texto literal dela. Esse
// resumo e injetado no prompt de geracao (scripts/image-prompt.mjs,
// buildReferenceStylePrompt) junto da paleta ja definida do produto, pra gerar
// uma imagem nova do PRODUTO DO CLIENTE nesse estilo.
//
// ESTA CAMADA E O PONTO: o gerador de imagem nunca ve a foto de referencia, so
// esta descricao. Como o prompt aqui proibe citar marca/logo/texto, a marca da
// referencia fisicamente nao chega ao gerador - nao ha o que copiar. Chegamos a
// cogitar anexar a foto direto no Codex (seria de graca e mostraria a composicao
// real), e o dono vetou justamente por isso: o custo de gerar este texto vale a
// garantia. Quem consome e a rota /api/images/style-brief, chamada pelo robo.
// ===========================================================================

export function buildReferenceStyleExtractionPrompt(): string {
  return [
    "Voce e um analista de composicao visual de infograficos de e-commerce.",
    "Olhe a imagem anexada e descreva SOMENTE a composicao e o estilo visual dela:",
    "- Quantidade e disposicao dos elementos graficos (icones, callouts, blocos de texto, cards).",
    "- Layout dos cards/paineis (arredondado, quadrado, com sombra, etc.) e como produto e texto se dividem no quadro.",
    "- Estilo de tipografia em termos gerais (ex.: bold moderna, fina elegante, serifada) - sem citar a fonte especifica.",
    "- Uso de setas, linhas de indicacao ou numeracao ligando texto a partes do produto.",
    "- Forma dos icones (circulo preenchido, contorno, quadrado, etc.).",
    "",
    "REGRAS CRITICAS:",
    "- NUNCA mencione, transcreva, descreva ou insinue o nome da marca, o logotipo, o texto do rotulo ou qualquer letra/numero legivel na imagem. Se aparecer marca/logo, ignore completamente - va direto para o proximo elemento de composicao.",
    "- NAO descreva a cor especifica usada (isso vem de outra fonte, nao repita aqui) nem o produto em si (qual produto e, pra que serve).",
    "- Responda em portugues do Brasil, texto corrido, no maximo 6 frases, sem JSON, sem lista com marcadores, sem markdown.",
  ].join("\n");
}

export async function extractReferenceStyle({
  imageUrl,
}: {
  imageUrl: string;
}): Promise<{ styleBrief: string; raw: string }> {
  const apiKey = process.env.AI_API_KEY;
  const baseUrl = (process.env.AI_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  const model = modeloDaTarefa("AI_MODEL_ESTILO_REFERENCIA");
  if (!apiKey) throw new Error("AI_API_KEY nao configurado");
  if (!/^https?:\/\//i.test(imageUrl)) throw new Error("URL de imagem de referencia invalida");

  const prompt = buildReferenceStyleExtractionPrompt();

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000); // era 45_000: GLM + variacao de provedor
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": process.env.APP_BASE_URL || "http://localhost:3000",
        "X-Title": "Central Visual de Curadoria - Estilo de Referencia",
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: "Voce analisa composicao visual de imagens. Responda somente com o texto pedido, sem markdown, sem JSON.",
          },
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: imageUrl } },
            ],
          },
        ],
        temperature: 0.4,
        max_tokens: orcamentoTokens(400),
        ...PARAMS_RACIOCINIO,
      }),
      signal: controller.signal,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Tempo limite da extracao de estilo excedido apos 45 segundos");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const raw = await response.json();
  if (!response.ok) throw new Error(`Erro IA ${response.status}: ${JSON.stringify(raw)}`);

  const content = String(raw.choices?.[0]?.message?.content ?? "").trim();
  if (!content) throw new Error("Extracao de estilo da referencia veio vazia.");
  return { styleBrief: content, raw: JSON.stringify(raw) };
}
