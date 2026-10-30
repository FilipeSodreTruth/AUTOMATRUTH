import { modeloDaTarefa, orcamentoTokens, PARAMS_RACIOCINIO } from "@/lib/ai-model";
export interface CatalogCandidate {
  id?: string;
  catalog_product_id?: string;
  name?: string;
  [key: string]: unknown;
}

// Confirma quais candidatos de catalogo (achados por GTIN/dominio/titulo, ou
// semeados por um vinculo fraco da curadoria) sao REALMENTE o mesmo produto,
// usando a mesma IA ja configurada no app (lib/enrich-product.ts usa o mesmo
// padrao). Fail-safe: qualquer erro (rede, HTTP, parse, sem AI_API_KEY) retorna
// lista vazia - nunca aceita um candidato por causa de uma falha da IA.
export async function validateCatalogCandidates(
  referenceName: string,
  referenceBrand: string | undefined,
  candidates: CatalogCandidate[]
): Promise<CatalogCandidate[]> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000); // era 20_000: GLM + variacao de provedor
  try {
    const withId = candidates.filter((c) => c.id || c.catalog_product_id);
    if (!withId.length) return [];

    const apiKey = process.env.AI_API_KEY;
    if (!apiKey) {
      console.warn(
        "[pricing-catalog-validation] AI_API_KEY nao configurada - validacao de candidatos desativada, concorrentes ficarao vazios."
      );
      return [];
    }

    const baseUrl = (process.env.AI_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
    const model = modeloDaTarefa("AI_MODEL_CATALOGO");

    const prompt = [
      `Produto de referencia: "${referenceName}"${referenceBrand ? ` (marca: ${referenceBrand})` : ""}`,
      "",
      "Candidatos encontrados no catalogo do Mercado Livre:",
      ...withId.map((c, i) => `${i + 1}. ${c.name || "(sem titulo)"}`),
      "",
      'Responda SOMENTE JSON: { "matches": [numeros dos candidatos que sao EXATAMENTE o mesmo produto de referencia - mesmo modelo/variacao, nao apenas parecido] }. Se nenhum for o mesmo produto, responda { "matches": [] }.'
    ].join("\n");

    const response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": process.env.APP_BASE_URL || "http://localhost:3000",
        "X-Title": "AutomaTruth - Validacao de concorrentes"
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "Responda somente JSON valido, curto, sem markdown." },
          { role: "user", content: prompt }
        ],
        temperature: 0,
        max_tokens: orcamentoTokens(150),
        ...PARAMS_RACIOCINIO
      }),
      signal: controller.signal
    });
    if (!response.ok) return [];
    const raw = await response.json();
    const content = String(raw.choices?.[0]?.message?.content ?? "");
    const cleaned = content.trim().replace(/^```json\s*/i, "").replace(/^```\s*/i, "").replace(/```$/i, "").trim();
    const match = cleaned.match(/\{[\s\S]*\}/);
    if (!match) return [];
    const parsed = JSON.parse(match[0]);
    const indices: unknown[] = Array.isArray(parsed.matches) ? parsed.matches : [];
    return indices
      .map((n) => withId[Number(n) - 1])
      .filter((c): c is CatalogCandidate => Boolean(c));
  } catch (error) {
    console.warn(
      "[pricing-catalog-validation] falha ao validar candidatos por IA (fail-safe: nenhum concorrente confirmado):",
      error instanceof Error ? error.message : error
    );
    return [];
  } finally {
    clearTimeout(timeout);
  }
}
