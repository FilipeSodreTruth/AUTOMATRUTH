import { NextResponse } from "next/server";
import { fromJsonString } from "@/lib/json";
import {
  basisPointsToPercent,
  centsToMoney,
  moneyToCents,
  percentToBasisPoints
} from "@/lib/marketplace-pricing";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import {
  findMinimumShopeePrice,
  findShopeePriceForReceivable,
  SHOPEE_POLICY_VERSION,
  type ShopeeSellerType
} from "@/lib/shopee-pricing";
import { parseManualPrices, readProductReviewIds } from "@/lib/manual-pricing";
import { readProductCost } from "@/lib/product-cost";

type GenerateShopeeBody = {
  mode: "margin" | "manual";
  marginPercent: number;
  taxPercent: number;
  extraPercent?: number;
  extraFixedFee?: number;
  manualPrices: Map<string, number>;
  productReviewIds: string[];
};

type ShopeeProduct = {
  id: string;
  sku: string | null;
  originalName: string;
  price: number | null;
  rawSpreadsheetData: string | null;
};

type PersistedShopeeResult = {
  data: {
    pricingRunId: string;
    productReviewId: string;
    sku: string | null;
    productName: string;
    cost: number | null;
    currentPrice: number | null;
    suggestedPrice: number;
    marketplaceFeePercent: number;
    marketplaceFeeAmount: number;
    fixedFeeAmount: number;
    shippingCostAmount: number;
    buyerFreeShipping: boolean;
    taxPercent: number;
    extraFixedFee: number;
    extraPercent: number;
    desiredMarginPercent: number | null;
    rawInput: string;
    rawMarketplaceFee: string;
    status: "ok";
  };
};

const SHOPEE_SELLER_TYPES = new Set<ShopeeSellerType>([
  "cnpj",
  "cpf_under_450",
  "cpf_over_450"
]);

const PERSISTENCE_BATCH_SIZE = 20;

function parseBody(value: unknown): GenerateShopeeBody | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const mode = body.mode === "manual" ? "manual" : "margin";
  const marginPercent = mode === "manual" ? 0 : readNonNegativeNumber(body.marginPercent);
  const taxPercent = readNonNegativeNumber(body.taxPercent);
  const extraPercent = readOptionalNonNegativeNumber(body.extraPercent);
  const extraFixedFee = readOptionalNonNegativeNumber(body.extraFixedFee);
  const productReviewIds = readProductReviewIds(body.productReviewIds);

  if (
    marginPercent == null ||
    taxPercent == null ||
    extraPercent === null ||
    extraFixedFee === null ||
    !productReviewIds
  ) {
    return null;
  }

  return {
    mode,
    marginPercent,
    taxPercent,
    manualPrices: parseManualPrices(body.manualPrices),
    productReviewIds,
    ...(extraPercent === undefined ? {} : { extraPercent }),
    ...(extraFixedFee === undefined ? {} : { extraFixedFee })
  };
}

function readNonNegativeNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

function readOptionalNonNegativeNumber(
  value: unknown
): number | null | undefined {
  return value === undefined ? undefined : readNonNegativeNumber(value);
}

function readSellerType(value: string | null | undefined): ShopeeSellerType {
  return SHOPEE_SELLER_TYPES.has(value as ShopeeSellerType)
    ? value as ShopeeSellerType
    : "cnpj";
}

function calculateProduct(
  product: ShopeeProduct,
  runId: string,
  sellerType: ShopeeSellerType,
  body: GenerateShopeeBody,
  manualPrice: number | undefined
): PersistedShopeeResult | null {
  const raw = fromJsonString<Record<string, unknown>>(
    product.rawSpreadsheetData,
    {}
  );
  const cost = readProductCost(raw);
  if (body.mode !== "manual" && (cost == null || cost <= 0)) return null;

  const extraPercent = body.extraPercent ?? 0;
  const extraFixedFee = body.extraFixedFee ?? 0;
  const costCents = moneyToCents(cost ?? 0, "cost");
  const currentPrice = product.price == null
    ? null
    : centsToMoney(moneyToCents(product.price, "currentPrice"));
  const taxBps = percentToBasisPoints(
    body.taxPercent,
    "taxPercent"
  );
  const extraPercentBps = percentToBasisPoints(
    extraPercent,
    "extraPercent"
  );
  const extraFixedCents = moneyToCents(
    extraFixedFee,
    "extraFixedFee"
  );
  const normalizedCost = centsToMoney(costCents);
  const normalizedTaxPercent = basisPointsToPercent(taxBps);
  const normalizedExtraPercent = basisPointsToPercent(
    extraPercentBps
  );
  const normalizedExtraFixedFee = centsToMoney(extraFixedCents);

  const scenario = body.mode === "manual"
    // manualPrice agora significa "valor liquido desejado" - resolve o
    // preco que atinge esse recebivel, nao usa o valor como preco final.
    ? findShopeePriceForReceivable({
        desiredNetReceivableCents: moneyToCents(manualPrice!, "manualPrice"),
        costCents,
        sellerType,
        taxBps,
        extraPercentBps,
        extraFixedCents
      })
    : findMinimumShopeePrice({
        costCents,
        sellerType,
        desiredMarginBps: percentToBasisPoints(body.marginPercent, "marginPercent"),
        taxBps,
        extraPercentBps,
        extraFixedCents
      });

  return {
    data: {
      pricingRunId: runId,
      productReviewId: product.id,
      sku: product.sku,
      productName: product.originalName,
      cost: cost != null ? normalizedCost : null,
      currentPrice,
      suggestedPrice: centsToMoney(scenario.priceCents),
      marketplaceFeePercent: basisPointsToPercent(
        scenario.fees.percentBps
      ),
      marketplaceFeeAmount: centsToMoney(
        scenario.fees.percentFeeCents
      ),
      fixedFeeAmount: centsToMoney(scenario.fees.fixedFeeCents),
      shippingCostAmount: centsToMoney(
        scenario.sellerShippingCostCents
      ),
      buyerFreeShipping: false,
      taxPercent: normalizedTaxPercent,
      extraFixedFee: normalizedExtraFixedFee,
      extraPercent: normalizedExtraPercent,
      desiredMarginPercent: body.mode === "manual" ? null : basisPointsToPercent(percentToBasisPoints(body.marginPercent, "marginPercent")),
      rawInput: JSON.stringify({
        cost: cost != null ? normalizedCost : null,
        currentPrice,
        mode: body.mode,
        taxPercent: normalizedTaxPercent,
        extraPercent: normalizedExtraPercent,
        extraFixedFee: normalizedExtraFixedFee
      }),
      rawMarketplaceFee: JSON.stringify(scenario.fees),
      status: "ok"
    }
  };
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Nao autenticado." },
      { status: 401 }
    );
  }
  if (isCliente(user)) {
    return NextResponse.json(
      { ok: false, error: "Recurso indisponível para contas cliente." },
      { status: 403 }
    );
  }

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return NextResponse.json(
      { ok: false, error: "Projeto nao encontrado." },
      { status: 404 }
    );
  }

  const body = parseBody(await request.json().catch(() => null));
  if (!body) {
    return NextResponse.json(
      { ok: false, error: "Parametros financeiros invalidos." },
      { status: 400 }
    );
  }

  const config = await prisma.projectMarketplaceConfig.findUnique({
    where: {
      projectId_marketplace: {
        projectId: id,
        marketplace: "shopee"
      }
    }
  });
  const sellerType = readSellerType(config?.sellerType);
  const products = await prisma.productReview.findMany({
    where: {
      projectId: id,
      id: { in: body.productReviewIds },
      OR: [
        { relationType: null },
        { relationType: { not: "variation" } }
      ],
      status: { not: "prohibited" }
    },
    select: {
      id: true,
      sku: true,
      originalName: true,
      price: true,
      rawSpreadsheetData: true
    }
  });

  const run = await prisma.pricingRun.create({
    data: {
      name: `Projeto ${project.name}`,
      userId: user.id,
      projectId: id,
      marketplace: "shopee",
      policyVersion: SHOPEE_POLICY_VERSION,
      sellerType,
      totalRows: products.length,
      status: "processing"
    }
  });

  let skipped = 0;
  let failed = 0;
  let persistenceFailed = 0;
  const results: PersistedShopeeResult[] = [];
  for (const product of products) {
    const raw = fromJsonString<Record<string, unknown>>(
      product.rawSpreadsheetData,
      {}
    );
    const cost = readProductCost(raw);
    if (body.mode !== "manual" && (cost == null || cost <= 0)) {
      skipped++;
      // Sem custo nao pode ser precificado no modo margem, mas ainda precisa
      // aparecer na revisao (como erro) - senao o produto some da lista sem
      // explicacao.
      await prisma.pricingProductResult.create({
        data: {
          pricingRunId: run.id,
          productReviewId: product.id,
          sku: product.sku,
          productName: product.originalName,
          cost,
          currentPrice: product.price,
          error: "Sem custo valido. Defina o custo no card do produto, na tela do produto ou no Bling.",
          status: "error"
        }
      });
      continue;
    }
    const manualPrice = body.mode === "manual" ? body.manualPrices.get(product.id) : undefined;
    if (body.mode === "manual" && (manualPrice == null || manualPrice <= 0)) {
      skipped++;
      await prisma.pricingProductResult.create({
        data: {
          pricingRunId: run.id,
          productReviewId: product.id,
          sku: product.sku,
          productName: product.originalName,
          cost,
          currentPrice: product.price,
          error: "Valor desejado não informado para este produto.",
          status: "error"
        }
      });
      continue;
    }
    try {
      const result = calculateProduct(
        product,
        run.id,
        sellerType,
        body,
        manualPrice
      );
      if (!result) {
        skipped++;
        continue;
      }
      results.push(result);
    } catch (error) {
      // findShopeePriceForReceivable lanca RangeError quando o valor liquido
      // desejado e inalcancavel (ex.: alvo absurdamente alto, taxas somando
      // >=100%) - sem isso o produto so incrementava "failed" e sumia da
      // lista de resultados sem explicacao nenhuma pro usuario.
      if (body.mode === "manual" && error instanceof RangeError) {
        failed++;
        await prisma.pricingProductResult.create({
          data: {
            pricingRunId: run.id,
            productReviewId: product.id,
            sku: product.sku,
            productName: product.originalName,
            cost,
            currentPrice: product.price,
            error: "Não foi possível atingir o valor líquido desejado para este produto.",
            status: "error"
          }
        });
        continue;
      }
      console.error(
        `[generate-shopee-prices] falha ao precificar produto ${product.id}:`,
        error instanceof Error ? error.message : error
      );
      failed++;
    }
  }

  for (
    let start = 0;
    start < results.length;
    start += PERSISTENCE_BATCH_SIZE
  ) {
    const batch = results.slice(start, start + PERSISTENCE_BATCH_SIZE);
    try {
      await prisma.$transaction(async (transaction) => {
        await Promise.all(
          batch.map((result) =>
            transaction.pricingProductResult.create(result)
          )
        );
      });
    } catch (error) {
      console.error(
        "[generate-shopee-prices] falha ao persistir lote:",
        error instanceof Error ? error.message : error
      );
      failed += batch.length;
      persistenceFailed += batch.length;
    }
  }

  const priced = results.length - persistenceFailed;
  await prisma.pricingRun.update({
    where: { id: run.id },
    data: {
      status: failed > 0 ? "completed_with_errors" : "completed",
      okRows: priced,
      errorRows: failed
    }
  });

  return NextResponse.json({
    ok: true,
    total: products.length,
    priced,
    skipped,
    failed,
    runId: run.id
  });
}
