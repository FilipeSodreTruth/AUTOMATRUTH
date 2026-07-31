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
  SHOPEE_POLICY_VERSION,
  type ShopeeSellerType
} from "@/lib/shopee-pricing";
import { parseBrazilianNumber } from "@/lib/utils";

type GenerateShopeeBody = {
  marginPercent: number;
  taxPercent: number;
  extraPercent?: number;
  extraFixedFee?: number;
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
    cost: number;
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
    desiredMarginPercent: number;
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

function readCost(raw: Record<string, unknown>): number | null {
  return parseBrazilianNumber(
    (
      raw.Custo ??
      raw.custo ??
      raw["Custo (R$)"] ??
      raw["Custo do produto"] ??
      raw["Preço de Custo"] ??
      raw["Preco de Custo"]
    ) as never
  );
}

function parseBody(value: unknown): GenerateShopeeBody | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  const marginPercent = readNonNegativeNumber(body.marginPercent);
  const taxPercent = readNonNegativeNumber(body.taxPercent);
  const extraPercent = readOptionalNonNegativeNumber(body.extraPercent);
  const extraFixedFee = readOptionalNonNegativeNumber(body.extraFixedFee);

  if (
    marginPercent == null ||
    taxPercent == null ||
    extraPercent === null ||
    extraFixedFee === null
  ) {
    return null;
  }

  return {
    marginPercent,
    taxPercent,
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
  body: GenerateShopeeBody
): PersistedShopeeResult | null {
  const raw = fromJsonString<Record<string, unknown>>(
    product.rawSpreadsheetData,
    {}
  );
  const cost = readCost(raw);
  if (cost == null || cost <= 0) return null;

  const extraPercent = body.extraPercent ?? 0;
  const extraFixedFee = body.extraFixedFee ?? 0;
  const costCents = moneyToCents(cost, "cost");
  const currentPrice = product.price == null
    ? null
    : centsToMoney(moneyToCents(product.price, "currentPrice"));
  const desiredMarginBps = percentToBasisPoints(
    body.marginPercent,
    "marginPercent"
  );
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
  const normalizedMarginPercent = basisPointsToPercent(
    desiredMarginBps
  );
  const normalizedTaxPercent = basisPointsToPercent(taxBps);
  const normalizedExtraPercent = basisPointsToPercent(
    extraPercentBps
  );
  const normalizedExtraFixedFee = centsToMoney(extraFixedCents);
  const scenario = findMinimumShopeePrice({
    costCents,
    sellerType,
    desiredMarginBps,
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
      cost: normalizedCost,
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
      desiredMarginPercent: normalizedMarginPercent,
      rawInput: JSON.stringify({
        cost: normalizedCost,
        currentPrice,
        marginPercent: normalizedMarginPercent,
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
    const cost = readCost(raw);
    if (cost == null || cost <= 0) {
      skipped++;
      // Sem custo nao pode ser precificado, mas ainda precisa aparecer na
      // revisao (como erro) - senao o produto some da lista sem explicacao.
      await prisma.pricingProductResult.create({
        data: {
          pricingRunId: run.id,
          productReviewId: product.id,
          sku: product.sku,
          productName: product.originalName,
          cost,
          currentPrice: product.price,
          error: "Sem custo valido. Defina o custo do produto no Bling antes de gerar o preco.",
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
        body
      );
      if (!result) {
        skipped++;
        continue;
      }
      results.push(result);
    } catch (error) {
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
