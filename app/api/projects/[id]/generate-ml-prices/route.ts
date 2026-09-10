import { NextResponse } from "next/server";
import { fromJsonString } from "@/lib/json";
import { parseWeightKg } from "@/lib/ml-market";
import { calculatePricingForRow, type PricingCompetitorInput } from "@/lib/pricing-engine";
import { resolveMlPricingCategory } from "@/lib/ml-pricing-category";
import { readMlPackageDimensions } from "@/lib/ml-package-dimensions";
import { parseUiSellerReputation } from "@/lib/ml-pricing-context";
import {
  quoteMlPricingMatrix,
  receivableMlPricingMatrix,
  toMlPricingScenarioPersistence
} from "@/lib/ml-pricing-result-matrix";
import { parseManualPrices, readProductReviewIds } from "@/lib/manual-pricing";
import { getActiveCompetitorSelections } from "@/lib/pricing-competitor-set";
import { findRecentShippingQuotes } from "@/lib/ml-shipping-quote-cache";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { parseBrazilianNumber } from "@/lib/utils";
import { readProductCost } from "@/lib/product-cost";

function averageCuratedCompetitorPrice(competitors: PricingCompetitorInput[]): number | null {
  const prices = competitors
    .map((competitor) => competitor.price)
    .filter((price): price is number => typeof price === "number" && Number.isFinite(price) && price > 0);
  if (!prices.length) return null;
  return prices.reduce((total, price) => total + price, 0) / prices.length;
}

// Roda o engine de precificacao em TODOS os produtos do projeto que tenham custo,
// usando peso/dados da planilha de curadoria. Cria uma PricingRun (visivel para
// quem tem acesso ao projeto, via projectId - nao so quem clicou) com um
// PricingProductResult + PricingCompetitor por produto, e espelha os agregados
// de volta no ProductReview (mantem o contrato do CSV/paineis existentes).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }

  const config = await request.json().catch(() => ({}));
  const mode: "margin" | "manual" = config.mode === "manual" ? "manual" : "margin";
  const manualPrices = mode === "manual" ? parseManualPrices(config.manualPrices) : new Map<string, number>();
  const marginPercent = Number(config.marginPercent) || 20;
  const taxPercent = Number(config.taxPercent) || 0;
  const extraPercent = Number(config.extraPercent) || 0;
  const extraFixedFee = Number(config.extraFixedFee) || 0;
  const sellerReputation = parseUiSellerReputation(config.reputation);
  const buyerFreeShippingDefault = Boolean(config.buyerFreeShipping);
  // Tipo de anuncio escolhido na tela vale pra rodada inteira; sem ele cai na
  // escolha salva do produto e, por fim, no Premium.
  const listingTypeIdChoice: "gold_special" | "gold_pro" | null =
    config.listingTypeId === "gold_special" || config.listingTypeId === "gold_pro" ? config.listingTypeId : null;
  const productReviewIds = readProductReviewIds(config.productReviewIds);
  if (!productReviewIds) {
    return NextResponse.json(
      { ok: false, error: "Selecione pelo menos um produto para gerar a precificação." },
      { status: 400 }
    );
  }

  // Produtos do projeto (sem variacoes - precifica o pai; sem proibidos) -
  // sempre restrito aos produtos marcados na tela, nunca "todos" implicito.
  const products = await prisma.productReview.findMany({
    where: {
      projectId: id,
      id: { in: productReviewIds },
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
      pricingListingTypeId: true,
      pricingBuyerFreeShipping: true,
      decisions: {
        where: { decision: "confirmed", candidateId: { not: null } },
        orderBy: { createdAt: "desc" },
        take: 1,
        select: {
          candidate: {
            select: { mlItemId: true, mlProductId: true }
          }
        }
      }
    }
  });

  const run = await prisma.pricingRun.create({
    data: {
      name: `Projeto ${project.name}`,
      userId: user.id,
      projectId: id,
      totalRows: products.length,
      status: "processing",
      sellerReputation
    }
  });

  // A rodada demora 3-6min (varias chamadas ML por produto) - roda em segundo
  // plano (o processo Node fica de pe entre requests, nao e serverless) e
  // devolve o runId na hora pro cliente acompanhar via poll em
  // /api/pricing/runs?id=. Erro inesperado fora do try/catch por produto
  // ainda marca a rodada como encerrada, senao o poll fica girando pra sempre.
  processRun(run.id, products, {
    buyerFreeShippingDefault,
    listingTypeIdChoice,
    mode,
    manualPrices,
    marginPercent,
    taxPercent,
    extraPercent,
    extraFixedFee,
    sellerReputation,
    defaultWeightG: config.defaultWeightG
  }).catch(async (error) => {
    console.error(
      `[generate-ml-prices] falha inesperada na rodada ${run.id}:`,
      error instanceof Error ? error.message : error
    );
    await prisma.pricingRun.update({
      where: { id: run.id },
      data: { status: "completed_with_errors" }
    }).catch(() => {});
  });

  return NextResponse.json({ ok: true, total: products.length, runId: run.id });
}

async function processRun(
  runId: string,
  products: Array<{
    id: string;
    sku: string | null;
    gtin: string | null;
    originalName: string;
    price: number | null;
    rawSpreadsheetData: string | null;
    pricingListingTypeId: string | null;
    pricingBuyerFreeShipping: boolean | null;
    decisions: Array<{ candidate: { mlItemId: string | null; mlProductId: string | null } | null }>;
  }>,
  config: {
    buyerFreeShippingDefault: boolean;
    listingTypeIdChoice: "gold_special" | "gold_pro" | null;
    mode: "margin" | "manual";
    manualPrices: Map<string, number>;
    marginPercent: number;
    taxPercent: number;
    extraPercent: number;
    extraFixedFee: number;
    sellerReputation: ReturnType<typeof parseUiSellerReputation>;
    defaultWeightG: unknown;
  }
) {
  const {
    buyerFreeShippingDefault,
    mode,
    manualPrices,
    marginPercent,
    taxPercent,
    extraPercent,
    extraFixedFee,
    sellerReputation
  } = config;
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
        const cost = readProductCost(raw);
        if (mode !== "manual" && (cost == null || cost <= 0)) {
          skipped++;
          // Sem custo nao pode ser precificado no modo margem (ele calcula o
          // preco a partir do custo), mas ainda precisa aparecer na revisao
          // (como erro) - senao o produto some da lista sem explicacao.
          await prisma.pricingProductResult.create({
            data: {
              pricingRunId: runId,
              productReviewId: product.id,
              sku: product.sku,
              productName: product.originalName,
              cost,
              currentPrice: product.price,
              error: "Sem custo valido. Defina o custo no card do produto, na tela do produto ou no Bling.",
              status: "error"
            }
          });
          return;
        }
        const manualPrice = mode === "manual" ? manualPrices.get(product.id) : undefined;
        if (mode === "manual" && (manualPrice == null || manualPrice <= 0)) {
          skipped++;
          await prisma.pricingProductResult.create({
            data: {
              pricingRunId: runId,
              productReviewId: product.id,
              sku: product.sku,
              productName: product.originalName,
              cost,
              currentPrice: product.price,
              error: "Valor desejado não informado para este produto.",
              status: "error"
            }
          });
          return;
        }
        const weightKg = parseWeightKg(raw.PesoBruto ?? raw.PesoLiquido ?? raw.Peso);
        // Escolha da rodada > escolha salva no produto > Premium (gold_pro).
        const selectedListingTypeId = config.listingTypeIdChoice
          ?? (product.pricingListingTypeId === "gold_special" ? "gold_special" : "gold_pro");
        // Preferencia de frete da rodada e o padrao - so usa a escolha do
        // produto se ele tiver uma salva explicitamente.
        const selectedBuyerFreeShipping = product.pricingBuyerFreeShipping ?? buyerFreeShippingDefault;
        // Categoria que o operador ja confirmou na mao pra este produto, em
        // qualquer rodada anterior. Sem isso a rodada nova voltava pro palpite
        // pelo nome e o trabalho de confirmar se perdia a cada reprecificacao.
        const previouslyConfirmed = await prisma.pricingProductResult.findFirst({
          where: {
            productReviewId: product.id,
            categoryStatus: "confirmed_manual",
            categoryId: { not: null },
            pricingRun: { marketplace: "mercado_livre" }
          },
          orderBy: { categoryConfirmedAt: "desc" },
          select: {
            categoryId: true, categoryName: true, categoryPath: true,
            categorySuggestions: true, categoryConfirmedAt: true
          }
        });
        const resolution = await resolveMlPricingCategory({
          previouslyConfirmed: previouslyConfirmed?.categoryId
            ? { ...previouslyConfirmed, categoryId: previouslyConfirmed.categoryId }
            : null,
          productName: product.originalName,
          gtin: product.gtin,
          confirmedCandidate: product.decisions?.[0]?.candidate ?? null
        });
        const row: Record<string, unknown> = {
          "Nome do Produto": product.originalName,
          "Código SKU": product.sku ?? "",
          GTIN: product.gtin ?? "",
          Custo: cost,
          "Preço Atual": product.price ?? "",
          "Peso (g)": weightKg != null ? Math.round(weightKg * 1000) : (config.defaultWeightG ?? ""),
          "Margem desejada %": marginPercent,
          "Imposto %": taxPercent,
          "Taxa extra %": extraPercent,
          "Taxa extra fixa": extraFixedFee,
          "Reputação vendedor": sellerReputation,
          "Tipo de Anúncio": selectedListingTypeId === "gold_pro" ? "Premium" : "Classico",
          "Frete grátis": selectedBuyerFreeShipping ? "always" : "never",
          "Categoria ML": resolution.categoryId ?? ""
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
            suppressAutomaticCompetitors: true,
            resolvedCategory: {
              categoryId: resolution.categoryId,
              categoryName: resolution.categoryName
            },
            // So inclui a flag quando realmente necessaria (modo manual) -
            // omitir no modo margem preserva byte a byte o objeto de opcoes
            // que ja existia antes desta mudanca (testes de regressao fazem
            // comparacao exata deste objeto, nao objectContaining).
            ...(mode === "manual" ? { allowMissingCost: true } : {})
          });
          const defaultWeightG = parseBrazilianNumber(config.defaultWeightG as any);
          const dimensions = readMlPackageDimensions(
            raw,
            defaultWeightG != null && defaultWeightG > 0 ? { weightG: defaultWeightG } : {}
          );
          const recentShippingQuotes = dimensions
            ? await findRecentShippingQuotes(product.id, dimensions)
            : undefined;
          const matrix = mode === "manual"
            ? await receivableMlPricingMatrix({
                categoryId: result.categoryId ?? "",
                // No modo manual, o valor digitado (manualPrice) agora
                // significa "quanto o vendedor quer receber liquido" - o
                // preco de venda e RESOLVIDO a partir dele, nao usado
                // diretamente. initialPrice e so o palpite inicial do loop
                // de convergencia (nao precisa ser exato).
                initialPrice: manualPrice!,
                desiredNetReceivable: manualPrice!,
                cost: cost ?? 0,
                taxPercent,
                extraPercent,
                extraFixedFee,
                dimensions,
                sellerReputation,
                selectedListingTypeId,
                selectedBuyerFreeShipping,
                recentShippingQuotes
              })
            : await quoteMlPricingMatrix({
                categoryId: result.categoryId ?? "",
                // cost so chega null aqui no modo manual - o gate no topo do
                // slice.map ja retornou antes de chegar neste branch (so
                // roda quando mode !== "manual") quando o modo e margem e
                // custo ausente/invalido.
                initialPrice: result.currentPrice ?? result.suggestedPrice ?? Math.max(cost! * 2, 10),
                cost: cost!,
                desiredMarginPercent: marginPercent,
                taxPercent,
                extraPercent,
                extraFixedFee,
                dimensions,
                sellerReputation,
                selectedListingTypeId,
                selectedBuyerFreeShipping,
                recentShippingQuotes
              });
          const persistedScenarios = matrix.scenarios.flatMap((scenario) =>
            toMlPricingScenarioPersistence(scenario, sellerReputation)
          ).map((scenario) => cost == null
            ? { ...scenario, netProfit: null, netMarginPercent: null }
            : scenario
          );
          const selectedScenario = matrix.selected;
          const persistedResult = selectedScenario?.suggestedPrice != null ? {
            ...result,
            desiredMarginPercent: mode === "manual" ? null : result.desiredMarginPercent,
            suggestedPrice: selectedScenario.suggestedPrice,
            marketplaceFeePercent: selectedScenario.percentageFee,
            marketplaceFeeAmount: selectedScenario.saleFeeAmount,
            fixedFeeAmount: selectedScenario.fixedFeeAmount,
            shippingCostAmount: selectedScenario.shippingCostAmount,
            buyerFreeShipping: selectedScenario.buyerFreeShipping,
            listingTypeId: selectedScenario.listingTypeId,
            rawMarketplaceFee: selectedScenario.quoteMetadata,
            error: null,
            status: "ok" as const
          } : {
            ...result,
            desiredMarginPercent: mode === "manual" ? null : result.desiredMarginPercent,
            suggestedPrice: null,
            marketplaceFeePercent: null,
            marketplaceFeeAmount: null,
            fixedFeeAmount: null,
            shippingCostAmount: null,
            buyerFreeShipping: selectedScenario?.buyerFreeShipping ?? false,
            listingTypeId: selectedScenario?.listingTypeId ?? selectedListingTypeId,
            rawMarketplaceFee: selectedScenario?.quoteMetadata ?? result.rawMarketplaceFee,
            error: selectedScenario?.missingContext || (mode === "manual"
              ? "Cotação ML incompleta para o preço informado."
              : "Cotação ML incompleta: não foi possível garantir a margem alvo."),
            status: "error" as const
          };
          await prisma.$transaction(async (transaction) => {
            await transaction.pricingProductResult.create({
              data: {
              pricingRunId: runId,
              productReviewId: product.id,
              sku: result.sku,
              productName: result.productName,
              categoryId: result.categoryId,
              categoryName: result.categoryName,
              categoryPath: JSON.stringify(resolution.categoryPath),
              categoryStatus: resolution.categoryStatus,
              categorySuggestions: JSON.stringify(resolution.categorySuggestions),
              categoryConfirmedAt: resolution.categoryConfirmedAt,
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
              desiredMarginPercent: persistedResult.desiredMarginPercent,
              differenceAmount: result.differenceAmount,
              differencePercent: result.differencePercent,
              competitivenessStatus: result.competitivenessStatus,
              listingTypeId: persistedResult.listingTypeId,
              rawInput: result.rawInput,
              rawMarketplaceFee: persistedResult.rawMarketplaceFee,
              error: persistedResult.error,
              status: persistedResult.status,
              scenarios: {
                create: persistedScenarios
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
            await transaction.productReview.update({
              where: { id: product.id },
              data: {
                mlSuggestedPrice: persistedResult.suggestedPrice,
                mlCompetitorAverage: curatedCompetitorAverage,
                mlShippingCost: persistedResult.shippingCostAmount ?? null,
                mlFeePercent: persistedResult.marketplaceFeePercent,
                mlPricedAt: new Date()
              }
            });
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
    // Atualiza o progresso por lote (nao por produto) - o loading visual so
    // precisa de "X de Y processados", nao granularidade por item.
    await prisma.pricingRun.update({
      where: { id: runId },
      data: { processedRows: { increment: slice.length } }
    });
  }

  await prisma.pricingRun.update({
    where: { id: runId },
    data: {
      status: failed > 0 ? "completed_with_errors" : "completed",
      okRows: priced,
      errorRows: failed,
      skippedRows: skipped
    }
  });
}
