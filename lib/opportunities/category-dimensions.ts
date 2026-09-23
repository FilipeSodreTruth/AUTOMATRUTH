// Peso e dimensao TIPICOS da embalagem, por categoria do Mercado Livre.
//
// Por que existe: a cotacao oficial de frete exige dimensao (missingInputContext
// em ml-pricing-scenarios.ts) e nao tem fallback local. A planilha da varredura
// traz so nome e custo - sao produtos que o cliente ainda esta avaliando comprar,
// entao peso real nao existe em lugar nenhum.
//
// De onde vem o numero, nesta ordem:
//   1. `CategoryPackageDimension` no banco (source "manual" = alguem mediu).
//   2. `CategoryPackageDimension` no banco (source "ia" = estimado antes).
//   3. Estimativa nova da IA a partir do NOME da categoria, gravada pra proxima.
//
// A estimativa e por CATEGORIA, nunca por rodada: um lote de roupa tem peca de
// 80 g e conjunto de 600 g, e um peso unico pra rodada inteira erraria os dois.
// A tela mostra a origem junto do veredito - estimativa nao pode passar por
// medicao.

import { prisma } from "@/lib/prisma";
import { meliFetchCached } from "@/lib/meli-client";
import type { MlPackageDimensions } from "@/lib/ml-package-dimensions";
import { modeloDaTarefa, orcamentoTokens, PARAMS_RACIOCINIO } from "@/lib/ai-model";

export type CategoryDimension = MlPackageDimensions & {
  /** Nome da categoria, para leitura humana na tela. */
  label: string;
  /** "ia" = estimado pelo nome da categoria; "manual" = medido por alguem. */
  source: "ia" | "manual";
};

// Limites de sanidade da estimativa. A IA erra, e erro grosseiro aqui vira frete
// grosseiramente errado - que vira veredito errado sobre comprar ou nao.
const LIMITES = {
  weightG: { min: 10, max: 30_000 },
  heightCm: { min: 1, max: 100 },
  widthCm: { min: 1, max: 100 },
  lengthCm: { min: 1, max: 100 }
};

function dentroDosLimites(d: MlPackageDimensions) {
  return (Object.keys(LIMITES) as Array<keyof typeof LIMITES>).every((campo) => {
    const valor = d[campo];
    return Number.isFinite(valor) && valor >= LIMITES[campo].min && valor <= LIMITES[campo].max;
  });
}

/** Dimensao ja conhecida da categoria, ou null. Nao chama IA. */
export async function dimensionForCategory(
  categoryId: string | null | undefined
): Promise<CategoryDimension | null> {
  const id = String(categoryId ?? "").trim();
  if (!id) return null;
  const linha = await prisma.categoryPackageDimension.findUnique({ where: { categoryId: id } });
  if (!linha) return null;
  return {
    label: linha.categoryName || id,
    weightG: linha.weightG,
    heightCm: linha.heightCm,
    widthCm: linha.widthCm,
    lengthCm: linha.lengthCm,
    source: linha.source === "manual" ? "manual" : "ia"
  };
}

/**
 * Dimensao da categoria, estimando pela IA e gravando quando ainda nao existe.
 * Devolve null se a estimativa falhar ou vier fora dos limites - nesse caso o
 * produto fica sem veredito, que e melhor que veredito sobre frete inventado.
 */
export async function ensureDimensionForCategory(
  categoryId: string | null | undefined
): Promise<CategoryDimension | null> {
  const id = String(categoryId ?? "").trim();
  if (!id) return null;

  const conhecida = await dimensionForCategory(id);
  if (conhecida) return conhecida;

  const nome = await nomeDaCategoria(id);
  const estimada = await estimarComIa(id, nome);
  if (!estimada) return null;

  await prisma.categoryPackageDimension.upsert({
    where: { categoryId: id },
    create: { categoryId: id, categoryName: nome, source: "ia", ...estimada },
    update: {}
  });
  return { label: nome || id, source: "ia", ...estimada };
}

async function nomeDaCategoria(categoryId: string): Promise<string | null> {
  const r = await meliFetchCached<{ name?: unknown }>(
    `/categories/${categoryId}`,
    {},
    24 * 60 * 60_000
  ).catch(() => null);
  const nome = String(r?.body?.name ?? "").trim();
  return nome || null;
}

export async function estimarComIa(
  categoryId: string,
  nome: string | null
): Promise<MlPackageDimensions | null> {
  const apiKey = process.env.AI_API_KEY;
  if (!apiKey || !nome) return null;
  const baseUrl = (process.env.AI_BASE_URL || "https://openrouter.ai/api/v1").replace(/\/$/, "");
  const model = modeloDaTarefa("AI_MODEL_OPORTUNIDADES");

  const prompt = [
    `Categoria do Mercado Livre Brasil: "${nome}" (id ${categoryId}).`,
    "",
    "Estime o peso e as dimensoes da EMBALAGEM de um produto TIPICO dessa categoria,",
    "como ele seria despachado pelos Correios ou pelo Mercado Envios.",
    "",
    "Regras:",
    "- Produto tipico, nao o maior nem o menor da categoria.",
    "- Peso da embalagem fechada, em GRAMAS (produto + embalagem).",
    "- Dimensoes da embalagem em CENTIMETROS.",
    "- Roupa dobrada em saco plastico costuma ter 2 a 5 cm de altura, nao 20.",
    "",
    'Responda SOMENTE com JSON: {"weightG":number,"heightCm":number,"widthCm":number,"lengthCm":number}'
  ].join("\n");

  try {
    const resposta = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: "Voce estima embalagem de e-commerce. Responda so JSON valido." },
          { role: "user", content: prompt }
        ],
        temperature: 0.2,
        max_tokens: orcamentoTokens(200),
        ...PARAMS_RACIOCINIO
      })
    });
    if (!resposta.ok) return null;
    const bruto: any = await resposta.json();
    const texto = String(bruto?.choices?.[0]?.message?.content ?? "");
    const json = texto.match(/\{[\s\S]*\}/);
    if (!json) return null;
    const d = JSON.parse(json[0]);
    const dimensao: MlPackageDimensions = {
      weightG: Math.round(Number(d.weightG)),
      heightCm: Number(d.heightCm),
      widthCm: Number(d.widthCm),
      lengthCm: Number(d.lengthCm)
    };
    // Fora dos limites e descartado: melhor sem veredito que com frete absurdo.
    return dentroDosLimites(dimensao) ? dimensao : null;
  } catch {
    return null;
  }
}

/** Categorias que continuam sem dimensao depois da tentativa de estimativa. */
export async function missingDimensionCategories(
  categoryIds: readonly (string | null | undefined)[]
): Promise<string[]> {
  const ids = [...new Set(categoryIds.map((id) => String(id ?? "").trim()).filter(Boolean))];
  if (!ids.length) return [];
  const existentes = await prisma.categoryPackageDimension.findMany({
    where: { categoryId: { in: ids } },
    select: { categoryId: true }
  });
  const conhecidas = new Set(existentes.map((linha) => linha.categoryId));
  return ids.filter((id) => !conhecidas.has(id));
}
