import { parseAiJson } from "@/lib/ai-copy";
import { modeloDaTarefa, orcamentoTokens, PARAMS_RACIOCINIO } from "@/lib/ai-model";

export type ClassifyItem = { id: string; name: string; brand: string | null; productType: string | null };
export type CategoryOption = { id: string; name: string };
export type ClassificationResult = { productId: string; categoryName: string };

// Prompt puro (sem I/O) - testado isolado. Reaproveita as categorias que ja existem
// no projeto antes de propor uma nova, para nao duplicar "Iluminacao"/"Luminarias"
// a cada importacao (ver spec, secao "Reuso de categoria").
export function buildClassificationPrompt(items: ClassifyItem[], existingCategories: CategoryOption[]): string {
  const categoriesBlock = existingCategories.length
    ? existingCategories.map((c) => `- ${c.name}`).join("\n")
    : "(nenhuma categoria existe ainda neste projeto)";
  const productsBlock = items
    .map((item) => `${item.id} | ${item.name} | marca: ${item.brand || "-"} | tipo: ${item.productType || "-"}`)
    .join("\n");
  return [
    "Classifique cada produto abaixo numa categoria, para agrupar produtos parecidos que podem reaproveitar a mesma foto de referencia visual de estilo.",
    "",
    "Categorias que ja existem neste projeto (reaproveite uma delas sempre que o produto encaixar bem, em vez de criar categoria nova parecida):",
    categoriesBlock,
    "",
    "Produtos a classificar (um por linha, formato \"id | nome | marca | tipo\"):",
    productsBlock,
    "",
    "Responda em JSON no formato exato: {\"atribuicoes\":[{\"produto_id\":\"...\",\"categoria\":\"Nome da Categoria\"}]}.",
    "Toda categoria deve ter um nome curto e generico (ex.: \"Iluminacao\", \"Potes organizadores\"), nunca o nome de um produto especifico.",
    "TODO produto da lista precisa aparecer exatamente uma vez no resultado. Se nao tiver certeza, use a categoria \"Outros\"."
  ].join("\n");
}

// Chamada de rede - mesma infra de lib/ai-copy.ts (OpenRouter via AI_API_KEY/AI_MODEL),
// sem provedor novo. So texto (sem foto): classificacao nao precisa de imagem.
export async function classifyProductsWithAi(
  items: ClassifyItem[],
  existingCategories: CategoryOption[]
): Promise<ClassificationResult[]> {
  const apiKey = process.env.AI_API_KEY;
  if (!apiKey) throw new Error("AI_API_KEY nao configurado");
  const baseUrl = (process.env.AI_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  const model = modeloDaTarefa("AI_MODEL_CATEGORIA");
  const prompt = buildClassificationPrompt(items, existingCategories);

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 60_000); // era 25_000: GLM + variacao de provedor
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
        "HTTP-Referer": process.env.APP_BASE_URL || "http://localhost:3000",
        "X-Title": "Central Visual de Curadoria Mercado Livre"
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "Responda somente JSON valido, curto, sem markdown e seguindo exatamente o modelo pedido." },
          { role: "user", content: prompt }
        ],
        temperature: 0.2,
        max_tokens: orcamentoTokens(2000),
        ...PARAMS_RACIOCINIO
      }),
      signal: controller.signal
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("Tempo limite da IA excedido ao classificar categorias");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const raw = await response.json();
  if (!response.ok) throw new Error(`Erro IA ${response.status}: ${JSON.stringify(raw)}`);
  const content = raw.choices?.[0]?.message?.content ?? "";
  const parsed = parseAiJson(content) as { atribuicoes?: Array<{ produto_id?: string; categoria?: string }> };

  const validIds = new Set(items.map((item) => item.id));
  const seen = new Set<string>();
  const results: ClassificationResult[] = [];
  for (const entry of parsed.atribuicoes ?? []) {
    const productId = String(entry.produto_id || "");
    const categoryName = String(entry.categoria || "").trim();
    if (!productId || !categoryName || !validIds.has(productId) || seen.has(productId)) continue;
    seen.add(productId);
    results.push({ productId, categoryName });
  }
  return results;
}
