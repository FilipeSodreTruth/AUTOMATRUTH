import { modeloDaTarefa, orcamentoTokens, PARAMS_RACIOCINIO } from "@/lib/ai-model";
// ===========================================================================
// CHECAGEM DE FIDELIDADE da imagem 4 (ambientada) gerada pelo robo local.
//
// So SINALIZA - nunca bloqueia nem reprova sozinha. Motivo: casos reais em que a
// imagem ambientada saiu com o produto ERRADO (pinos de um plugue em fileira reta
// em vez do arranjo real, lampada com a rosca invertida) passaram pela revisao
// humana sem chamar atencao. Uma chamada de visao barata (mesmo modelo/chave do
// diretor de arte, OpenRouter) compara a foto de referencia usada na geracao com
// o resultado e devolve um aviso curto pro revisor decidir - decisao final
// continua humana (ver Armadilhas do CLAUDE.md: "candidato nao confirmado nunca
// vira dado usado", mesmo espirito aqui pra checagem automatica).
// ===========================================================================

export type FidelityCheckResult = { ok: boolean; motivo?: string };

const PROMPT = `Voce e um revisor de qualidade de imagens de e-commerce. Compare a FOTO DE REFERENCIA (produto real, fotografado) com a IMAGEM GERADA (foto ambientada, produto em uso) e diga se e o MESMO PRODUTO FISICO.

O que IMPORTA (motivo real pra reprovar):
- Numero de pinos/contatos/roscas diferente do real, ou disposicao espacial diferente (ex.: pinos alinhados numa referencia que na verdade sao desalinhados/triangulares).
- Peca de encaixe (pino de plugue, rosca de lampada/parafuso, conector) invertida, espelhada ou virada pro lado errado.
- Formato, proporcao, cor ou quantidade de itens claramente diferente do produto real.
- Um produto genuinamente DIFERENTE do fotografado (categoria errada, modelo errado).

O que NAO IMPORTA (nao reprove por isso - e esperado numa foto ambientada):
- Angulo de camera diferente, cena/fundo diferente, iluminacao diferente, produto em uso/instalado em vez de foto de estudio.
- Pequena variacao de enquadramento ou distancia.

Responda SOMENTE com JSON valido, sem markdown: {"ok": true} se o produto bate, ou {"ok": false, "motivo": "1 frase curta e especifica do que esta errado"} se nao bate.`;

// Chama o modelo (mesmo AI_API_KEY/AI_BASE_URL/AI_MODEL do diretor de arte).
// Falha de rede/parse -> {ok: true} (nao bloqueia o upload por indisponibilidade
// da checagem; ela e um bonus, nao um gate).
export async function checkImageFidelity({
  referenceUrl,
  generatedUrl,
}: {
  referenceUrl: string;
  generatedUrl: string;
}): Promise<FidelityCheckResult> {
  const apiKey = process.env.AI_API_KEY;
  if (!apiKey || !referenceUrl || !generatedUrl) return { ok: true };
  const baseUrl = (process.env.AI_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  // Gemini 3.8 Flash, NAO o GLM: e a unica tarefa de comparacao visual FINA entre
  // duas imagens. Comparativo 2026-09-23, 8 casos (4 com defeito real conferido a
  // olho - garfo de 3 dentes virou 4, escala da seringa 1-3-2-4): Gemini 3.8 8/8;
  // GLM 5/8 com raciocinio minimal, 6/8 medium, 5/8 high - ele deixa passar o
  // defeito. Como esta checagem e fail-safe ("ok" quando nao ve nada), deixar
  // passar e silencioso. Custo ~US$0,004 por foto ambientada.
  const model = modeloDaTarefa("AI_MODEL_FIDELIDADE", "google/gemini-3.8-flash");

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000); // era 30_000: GLM + variacao de provedor
  try {
    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": process.env.APP_BASE_URL || "http://localhost:3000",
        "X-Title": "Central Visual de Curadoria - Checagem de Fidelidade",
      },
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: PROMPT },
              { type: "text", text: "FOTO DE REFERENCIA:" },
              { type: "image_url", image_url: { url: referenceUrl } },
              { type: "text", text: "IMAGEM GERADA:" },
              { type: "image_url", image_url: { url: generatedUrl } },
            ],
          },
        ],
        temperature: 0.1,
        max_tokens: orcamentoTokens(300),
        // Sem forcar esforco de raciocinio: foi a configuracao medida (8/8).
        provider: PARAMS_RACIOCINIO.provider,
      }),
      signal: controller.signal,
    });
    if (!response.ok) return { ok: true };
    const raw = await response.json();
    const content = String(raw?.choices?.[0]?.message?.content ?? "").trim();
    const cleaned = content.replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return { ok: true };
    const parsed = JSON.parse(match[0]);
    if (parsed?.ok === false && typeof parsed?.motivo === "string" && parsed.motivo.trim()) {
      return { ok: false, motivo: parsed.motivo.trim().slice(0, 300) };
    }
    return { ok: true };
  } catch {
    return { ok: true };
  } finally {
    clearTimeout(timeout);
  }
}
