import { NextResponse } from "next/server";
import { fromJsonString } from "@/lib/json";
import { parseWeightKg } from "@/lib/ml-market";
import { calculatePricingForRow, type PricingCompetitorInput } from "@/lib/pricing-engine";
import { calculateMlPricingScenario, type MlScenarioDimensions } from "@/lib/ml-pricing-scenarios";
import { getActiveCompetitorSelections } from "@/lib/pricing-competitor-set";
import { canAccessProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { parseBrazilianNumber } from "@/lib/utils";
import { normalizeFreeShippingPreference } from "@/lib/pricing-shipping-policy";

function readCost(raw: Record<string, unknown>): number | null {
  return parseBrazilianNumber(
    (raw.Custo ?? raw.custo ?? raw["Custo (R$)"] ?? raw["Custo do produto"] ?? raw["Preço de Custo"] ?? raw["Preco de Custo"]) as any
  );
}

function averageCuratedCompetitorPrice(competitors: PricingCompetitorInput[]): number | null {
  const prices = competitors
    .map((competitor) => competitor.price)
    .filter((price): price is number => typeof price === "number" && Number.isFinite(price) && price > 0);
  if (!prices.length) return null;
  return prices.reduce((total, price) => total + price, 0) / prices.length;
}

function readDimension(raw: Record<string, unknown>, names: string[]) {
  for (const name of names) {
    const value = parseBrazilianNumber(raw[name] as any);
    if (value !== null && value > 0) return value;
  }
  return null;
}

function productDimensions(raw: Record<string, unknown>, weightKg: number | null): MlScenarioDimensions | null {
  const heightCm = readDimension(raw, ["Altura", "Altura (cm)", "Altura cm", "Altura do Produto Embalado(cm)", "Altura do Produto"]);
  const widthCm = readDimension(raw, ["Largura", "Largura (cm)", "Largura cm", "Largura do Produto Embalado(cm)", "Largura do produto"]);
  const lengthCm = readDimension(raw, ["Comprimento", "Comprimento (cm)", "Comprimento cm", "Profundidade", "Profundidade (cm)", "Profundidade cm", "Profundidade do produto Embalado(cm)", "Profundidade do produto"]);
  const weightG = weightKg != null ? Math.round(weightKg * 1000) : null;
  return heightCm && widthCm && lengthCm && weightG ? { heightCm, widthCm, lengthCm, weightG } : null;
}

// Roda o engine de precificacao em TODOS os produtos do projeto que tenham custo,
// usando peso/dados da planilha de curadoria. Cria uma PricingRun (visivel para
// quem tem acesso ao projeto, via projectId - nao so quem clicou) com um
// PricingProductResult + PricingCompetitor por produto, e espelha os agregados
// de volta no ProductReview (mantem o contrato do CSV/paineis existentes).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !canAccessProject(user, project)) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }

  const config = await request.json().catch(() => ({}));
  const marginPercent = Number(config.marginPercent) || 20;
  const taxPercent = Number(config.taxPercent) || 0;
  const reputation = String(config.reputation || "verde");
  const listingType = String(config.listingType || "Classico");
  const freeShippingPreference = normalizeFreeShippingPreference(config.freeShippingPreference);
  const logisticType = ["drop_off", "cross_docking", "xd_drop_off", "fulfillment", "self_service"].includes(String(config.logisticType))
    ? String(config.logisticType)
    : "drop_off";

  // Produtos do projeto (sem variacoes - precifica o pai; sem proibidos).
  const products = await prisma.productReview.findMany({
    where: {
      projectId: id,
      OR: [
        { relationType: null },
        { relationType: { not: "variation" } }
      ],
      status: { not: "prohibited" }
    },
    select: {
      id: true,
      sku: true,
      gtin: true,
      originalName: true,
      price: true,
      rawSpreadsheetData: true,
      candidates: {
        orderBy: [{ score: "desc" }, { createdAt: "desc" }],
        take: 1,
        select: { categoryId: true }
      }
    }
  });

  const run = await prisma.pricingRun.create({
    data: { name: `Projeto ${project.name}`, userId: user.id, projectId: id, totalRows: products.length, status: "processing" }
  });

  let priced = 0;
  let skipped = 0;
  let failed = 0;

  // Concorrencia limitada (o engine faz varias chamadas ML por produto).
  const CHUNK = 4;
  for (let start = 0; start < products.length; start += CHUNK) {
    const slice = products.slice(start, start + CHUNK);
    await Promise.all(
      slice.map(async (product) => {
        const raw = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});
        const cost = readCost(raw);
        if (cost == null || cost <= 0) {
          skipped++;
          return;
        }
        const weightKg = parseWeightKg(raw.PesoBruto ?? raw.PesoLiquido ?? raw.Peso);
        const categoryId = product.candidates[0]?.categoryId ?? "";
        const row: Record<string, unknown> = {
          "Nome do Produto": product.originalName,
          "Código SKU": product.sku ?? "",
          GTIN: product.gtin ?? "",
          Custo: cost,
          "Preço Atual": product.price ?? "",
          "Peso (g)": weightKg != null ? Math.round(weightKg * 1000) : (config.defaultWeightG ?? ""),
          "Margem desejada %": marginPercent,
          "Imposto %": taxPercent,
          "Reputação vendedor": reputation,
          "Tipo de Anúncio": listingType,
          "Frete grátis": freeShippingPreference,
          "Categoria ML": categoryId
        };
        try {
          const activeSelections = await getActiveCompetitorSelections(product.id);
          const curatedCompetitors: PricingCompetitorInput[] = activeSelections
            .filter((selection) => selection.lastCapturedPrice != null)
            .map((selection) => ({
              competitorSelectionId: selection.id,
              mlItemId: selection.mlItemId,
              sellerId: selection.sellerId ?? undefined,
              title: selection.title ?? undefined,
              permalink: selection.permalink ?? undefined,
              imageUrl: selection.imageUrl ?? undefined,
              price: selection.lastCapturedPrice,
              isValidForPricing: true
            }));
          const curatedCompetitorAverage = averageCuratedCompetitorPrice(curatedCompetitors);
          const result = await calculatePricingForRow(row, null, product.id, {
            curatedCompetitors,
            suppressAutomaticCompetitors: true
          });
          const dimensions = productDimensions(raw, weightKg);
          const scenarioInputs = result.categoryId
            ? await Promise.all((["gold_special", "gold_pro"] as const).map((listingTypeId) => calculateMlPricingScenario({
              categoryId: result.categoryId!,
              listingTypeId,
              initialPrice: result.currentPrice ?? result.suggestedPrice ?? Math.max(cost * 2, 10),
              cost,
              desiredMarginPercent: marginPercent,
              taxPercent,
              extraPercent: parseBrazilianNumber(raw["Taxa extra %"] as any) ?? 0,
              extraFixedFee: parseBrazilianNumber(raw["Taxa extra fixa"] as any) ?? 0,
              freeShippingPreference,
              dimensions,
              logistics: { mode: "me2", logisticType }
            })))
            : [];
          const configuredListingType = listingType.toLowerCase().includes("premium") ? "gold_pro" : "gold_special";
          const selectedScenario = scenarioInputs.find((scenario) => scenario.listingTypeId === configuredListingType);
          const persistedResult = selectedScenario?.suggestedPrice != null ? {
            ...result,
            suggestedPrice: selectedScenario.suggestedPrice,
            marketplaceFeePercent: selectedScenario.percentageFee,
            marketplaceFeeAmount: selectedScenario.saleFeeAmount,
            fixedFeeAmount: selectedScenario.fixedFeeAmount,
            shippingCostAmount: selectedScenario.shippingCostAmount,
            buyerFreeShipping: selectedScenario.buyerFreeShipping,
            listingTypeId: selectedScenario.listingTypeId
          } : {
            ...result,
            suggestedPrice: null,
            marketplaceFeePercent: null,
            marketplaceFeeAmount: null,
            fixedFeeAmount: null,
            shippingCostAmount: null,
            buyerFreeShipping: false,
            error: selectedScenario?.missingContext || "Cotação ML incompleta: não foi possível garantir a margem alvo.",
            status: "error" as const
          };
          await prisma.pricingProductResult.create({
            data: {
              pricingRunId: run.id,
              productReviewId: product.id,
              sku: result.sku,
              productName: result.productName,
              categoryId: result.categoryId,
              categoryName: result.categoryName,
              catalogProductId: result.catalogProductId,
              cost: result.cost,
              currentPrice: result.currentPrice,
              suggestedPrice: persistedResult.suggestedPrice,
              competitorAverage: result.competitorAverage,
              competitorMin: result.competitorMin,
              competitorMax: result.competitorMax,
              competitorCount: result.competitorCount,
              marketplaceFeePercent: persistedResult.marketplaceFeePercent,
              marketplaceFeeAmount: persistedResult.marketplaceFeeAmount,
              fixedFeeAmount: persistedResult.fixedFeeAmount,
              shippingCostAmount: persistedResult.shippingCostAmount,
              buyerFreeShipping: persistedResult.buyerFreeShipping,
              taxPercent: result.taxPercent,
              extraFixedFee: result.extraFixedFee,
              extraPercent: result.extraPercent,
              desiredMarginPercent: result.desiredMarginPercent,
              differenceAmount: result.differenceAmount,
              differencePercent: result.differencePercent,
              competitivenessStatus: result.competitivenessStatus,
              listingTypeId: persistedResult.listingTypeId,
              rawInput: result.rawInput,
              rawMarketplaceFee: result.rawMarketplaceFee,
              error: persistedResult.error,
              status: persistedResult.status,
              scenarios: {
                create: scenarioInputs.map((scenario) => ({
                  listingTypeId: scenario.listingTypeId,
                  suggestedPrice: scenario.suggestedPrice,
                  marketplaceFeePercent: scenario.percentageFee,
                  marketplaceFeeAmount: scenario.saleFeeAmount,
                  fixedFeeAmount: scenario.fixedFeeAmount,
                  shippingCostAmount: scenario.shippingCostAmount,
                  taxAmount: scenario.taxAmount,
                  extraFeeAmount: scenario.extraFeeAmount,
                  netReceivable: scenario.netReceivable,
                  netProfit: scenario.netProfit,
                  netMarginPercent: scenario.netMarginPercent,
                  logisticType,
                  shippingMode: "me2",
                  buyerShippingStatus: scenario.buyerFreeShipping ? "free" : "paid_by_buyer",
                  quoteConfidence: scenario.quoteConfidence,
                  missingContext: scenario.missingContext
                }))
              },
              competitors: {
                create: result.competitors.map((competitor) => ({
                  competitorSelectionId: competitor.competitorSelectionId,
                  mlItemId: competitor.mlItemId,
                  sellerId: competitor.sellerId,
                  title: competitor.title,
                  price: competitor.price,
                  permalink: competitor.permalink,
                  imageUrl: competitor.imageUrl,
                  freeShipping: Boolean(competitor.freeShipping),
                  listingTypeId: competitor.listingTypeId,
                  isValidForPricing: competitor.isValidForPricing !== false,
                  reviewStatus: competitor.reviewStatus || "pending",
                  suspectReason: competitor.suspectReason,
                  rawData: competitor.rawData
                }))
              }
            }
          });
          await prisma.productReview.update({
            where: { id: product.id },
            data: {
              mlSuggestedPrice: persistedResult.suggestedPrice,
              mlCompetitorAverage: curatedCompetitorAverage,
              mlShippingCost: persistedResult.shippingCostAmount ?? null,
              mlFeePercent: persistedResult.marketplaceFeePercent,
              mlPricedAt: new Date()
            }
          });
          if (persistedResult.suggestedPrice != null) priced++;
          else failed++;
        } catch (error) {
          console.error(
            `[generate-ml-prices] falha ao precificar produto ${product.id}:`,
            error instanceof Error ? error.message : error
          );
          failed++;
        }
      })
    );
  }

  await prisma.pricingRun.update({
    where: { id: run.id },
    data: { status: failed > 0 ? "completed_with_errors" : "completed", okRows: priced, errorRows: failed }
  });

  return NextResponse.json({ ok: true, total: products.length, priced, skipped, failed, runId: run.id });
}
