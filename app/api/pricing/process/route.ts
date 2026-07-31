import { NextResponse } from "next/server";
import { calculatePricingForRow, type PricingCalculationResult } from "@/lib/pricing-engine";
import { ML_STANDARD_LOGISTICS, parseUiSellerReputation } from "@/lib/ml-pricing-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { getSetting } from "@/lib/webhooks";
import { parseBrazilianNumber } from "@/lib/utils";

// Historico de precos: vincula o SKU ao produto de catalogo encontrado e grava um
// snapshot por concorrente valido a cada run.
async function savePriceSnapshots(result: PricingCalculationResult) {
  try {
    const key = (result.sku || result.productName).trim().toLowerCase();
    if (!key) return;
    const tracked = await prisma.trackedProduct.upsert({
      where: { key },
      create: {
        key,
        sku: result.sku,
        productName: result.productName,
        catalogProductId: result.catalogProductId,
        categoryId: result.categoryId,
        matchSource: result.catalogProductId ? "catalog_search" : null,
        lastVerifiedAt: new Date()
      },
      update: {
        productName: result.productName,
        catalogProductId: result.catalogProductId ?? undefined,
        categoryId: result.categoryId ?? undefined,
        lastVerifiedAt: new Date()
      }
    });

    const snapshots = result.competitors
      .filter((competitor) => competitor.isValidForPricing !== false && typeof competitor.price === "number" && competitor.price > 0)
      .map((competitor) => ({
        trackedProductId: tracked.id,
        mlItemId: competitor.mlItemId,
        sellerId: competitor.sellerId,
        price: competitor.price as number,
        listingTypeId: competitor.listingTypeId,
        freeShipping: Boolean(competitor.freeShipping),
        source: "catalog_items"
      }));

    if (snapshots.length) {
      await prisma.priceSnapshot.createMany({ data: snapshots });
    }
  } catch {
    // Historico nunca deve quebrar o fluxo de precificacao.
  }
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const payload = await request.json();
  const row = payload.row || {};
  const packageDefaults = readPackageDefaults(payload.packageDefaults);
  const rowNumber = Number(payload.rowNumber || row.LinhaPlanilha || 0) || null;
  const runId = String(payload.runId || "");

  if (!runId) {
    return NextResponse.json({ ok: false, error: "runId obrigatorio." }, { status: 400 });
  }

  const setting = await getSetting();
  // Webhook n8n e apenas fallback legado: o caminho principal e a API ML direta (OAuth do app).
  const webhookUrl = setting.pricingWebhookUrl || process.env.N8N_WEBHOOK_PRICING_URL || null;

  try {
    const result = await calculatePricingForRow(
      row,
      webhookUrl,
      undefined,
      packageDefaults ? { packageDefaults } : undefined
    );
    const sellerReputation = parseUiSellerReputation(
      row["Reputacao vendedor"] ?? row["Reputação vendedor"] ?? row.sellerReputation
    );
    const scenarioSnapshots = result.scenarios.map((scenario) => ({
      ...scenario,
      buyerShippingStatus: scenario.buyerFreeShipping ? "free" : "paid_by_buyer",
      sellerReputation
    }));
    const created = await prisma.pricingProductResult.create({
      data: {
        pricingRunId: runId,
        rowNumber,
        sku: result.sku,
        productName: result.productName,
        categoryId: result.categoryId,
        categoryName: result.categoryName,
        catalogProductId: result.catalogProductId,
        cost: result.cost,
        currentPrice: result.currentPrice,
        suggestedPrice: result.suggestedPrice,
        competitorAverage: result.competitorAverage,
        competitorMin: result.competitorMin,
        competitorMax: result.competitorMax,
        competitorCount: result.competitorCount,
        marketplaceFeePercent: result.marketplaceFeePercent,
        marketplaceFeeAmount: result.marketplaceFeeAmount,
        fixedFeeAmount: result.fixedFeeAmount,
        shippingCostAmount: result.shippingCostAmount,
        buyerFreeShipping: result.buyerFreeShipping,
        taxPercent: result.taxPercent,
        extraFixedFee: result.extraFixedFee,
        extraPercent: result.extraPercent,
        desiredMarginPercent: result.desiredMarginPercent,
        differenceAmount: result.differenceAmount,
        differencePercent: result.differencePercent,
        competitivenessStatus: result.competitivenessStatus,
        listingTypeId: result.listingTypeId,
        rawInput: result.rawInput,
        rawMarketplaceFee: result.rawMarketplaceFee,
        error: result.error,
        status: result.status,
        scenarios: {
          create: scenarioSnapshots.map((scenario) => ({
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
            logisticType: ML_STANDARD_LOGISTICS.logisticType,
            shippingMode: ML_STANDARD_LOGISTICS.mode,
            buyerShippingStatus: scenario.buyerShippingStatus,
            sellerReputation: scenario.sellerReputation,
            mandatoryFreeShipping: scenario.mandatoryFreeShipping,
            quoteSource: scenario.quoteSource,
            quotedAt: new Date(scenario.quotedAt),
            billableWeightG: scenario.billableWeightG,
            shippingDiscountRate: scenario.shippingDiscountRate,
            shippingDiscountType: scenario.shippingDiscountType,
            shippingPromotedAmount: scenario.shippingPromotedAmount,
            quoteMetadata: scenario.quoteMetadata,
            quoteConfidence: scenario.quoteConfidence,
            missingContext: scenario.missingContext
          }))
        },
        competitors: {
          create: result.competitors.map((competitor) => ({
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
      },
      include: { competitors: true }
    });

    await prisma.pricingRun.update({
      where: { id: runId },
      data: {
        okRows: { increment: result.status === "ok" ? 1 : 0 },
        errorRows: { increment: result.status === "error" ? 1 : 0 }
      }
    });

    await savePriceSnapshots(result);

    return NextResponse.json({
      ok: result.status === "ok",
      resultId: created.id,
      result: { ...result, scenarios: scenarioSnapshots }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Erro desconhecido";
    const created = await prisma.pricingProductResult.create({
      data: {
        pricingRunId: runId,
        rowNumber,
        productName: String(row["Nome do Produto"] || row.Produto || row.Nome || "Produto sem nome"),
        rawInput: JSON.stringify(row),
        error: message,
        status: "error"
      }
    });

    await prisma.pricingRun.update({
      where: { id: runId },
      data: { errorRows: { increment: 1 } }
    });

    return NextResponse.json({ ok: false, resultId: created.id, error: message }, { status: 500 });
  }
}

function readPackageDefaults(value: unknown) {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const heightCm = positiveNumber(raw.heightCm);
  const widthCm = positiveNumber(raw.widthCm);
  const lengthCm = positiveNumber(raw.lengthCm);
  const weightG = positiveNumber(raw.weightG);
  if (heightCm === null && widthCm === null && lengthCm === null && weightG === null) {
    return null;
  }
  return {
    ...(heightCm === null ? {} : { heightCm }),
    ...(widthCm === null ? {} : { widthCm }),
    ...(lengthCm === null ? {} : { lengthCm }),
    ...(weightG === null ? {} : { weightG })
  };
}

function positiveNumber(value: unknown) {
  const parsed = parseBrazilianNumber(value as never);
  return parsed !== null && parsed > 0 ? parsed : null;
}
