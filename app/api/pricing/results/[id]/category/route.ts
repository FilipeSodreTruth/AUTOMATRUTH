import { NextResponse } from "next/server";
import { withCurrentProductCost } from "@/lib/pricing-current-cost";
import { fromJsonString } from "@/lib/json";
import { meliFetch } from "@/lib/meli-client";
import {
  parseMlCategorySuggestions,
  resolveMlPricingCategory,
  searchMlCategorySuggestions
} from "@/lib/ml-pricing-category";
import { readMlPackageDimensions } from "@/lib/ml-package-dimensions";
import { parseUiSellerReputation } from "@/lib/ml-pricing-context";
import {
  evaluateMlPricingMatrix,
  quoteMlPricingMatrix,
  toMlPricingScenarioPersistence,
  type MlPricingScenarioPersistence
} from "@/lib/ml-pricing-result-matrix";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

type RouteContext = { params: Promise<{ id: string }> };

class CategoryConflictError extends Error {}

export async function POST(request: Request, context: RouteContext) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Não autenticado." },
      { status: 401 }
    );
  }
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });
  const body = await request.json().catch(() => null) as {
    action?: unknown;
    query?: unknown;
  } | null;
  if (body?.action !== "refresh") {
    return NextResponse.json(
      { ok: false, error: "Ação inválida." },
      { status: 400 }
    );
  }
  const manualQuery = typeof body.query === "string" ? body.query.trim() : "";

  const loaded = await loadAccessibleMlResult(context, user);
  if (loaded.response) return loaded.response;
  const result = loaded.result!;
  // Com "query" (busca manual, tipo o seletor de categoria do Bling): usa o
  // termo digitado direto, sem passar pela resolucao automatica por
  // anuncio/GTIN. Sem "query": comportamento automatico de sempre.
  const suggestions = manualQuery
    ? await searchMlCategorySuggestions(manualQuery)
    : parseMlCategorySuggestions(JSON.stringify((await resolveMlPricingCategory({
        productName: result.productName,
        gtin: null,
        confirmedCandidate: null
      })).categorySuggestions));
  await prisma.pricingProductResult.update({
    where: { id: result.id },
    data: { categorySuggestions: JSON.stringify(suggestions) }
  });

  return NextResponse.json({ ok: true, suggestions });
}

export async function PUT(request: Request, context: RouteContext) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Não autenticado." },
      { status: 401 }
    );
  }
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });
  const body = await request.json().catch(() => null) as {
    categoryId?: unknown;
  } | null;
  const categoryId = typeof body?.categoryId === "string"
    ? body.categoryId.trim()
    : "";
  if (!/^MLB\d+$/.test(categoryId)) {
    return NextResponse.json(
      { ok: false, error: "Categoria inválida." },
      { status: 400 }
    );
  }

  const loaded = await loadAccessibleMlResult(context, user);
  if (loaded.response) return loaded.response;
  const result = loaded.result!;
  // Qualquer categoria valida no Mercado Livre pode ser confirmada aqui -
  // nao so as 3 sugestoes automaticas (busca manual, tipo o seletor de
  // categoria do Bling na exportacao). A validacao de verdade e a chamada
  // oficial /categories/{id} logo abaixo, nao a lista de sugestoes.
  const officialCategory = await validateOfficialCategory(categoryId);
  if (!officialCategory) {
    return NextResponse.json(
      { ok: false, error: "Categoria não validada pelo Mercado Livre." },
      { status: 422 }
    );
  }
  // Premium (gold_pro) e o padrao da margem/preco calculado - so usa
  // Classico se o resultado ja tiver essa escolha explicita salva.
  const selectedListingTypeId = result.listingTypeId === "gold_special"
    ? "gold_special"
    : "gold_pro";
  // Mantem a preferencia de frete ja usada nesse resultado - reconfirmar a
  // categoria nao deve trocar a escolha de frete por baixo dos panos.
  const selectedBuyerFreeShipping = Boolean(result.buyerFreeShipping);
  const raw = fromJsonString<Record<string, unknown>>(
    result.productReview?.rawSpreadsheetData || result.rawInput,
    {}
  );
  const sellerReputation = parseUiSellerReputation(
    result.pricingRun.sellerReputation
  );
  // Resultado de modo manual (sem margem alvo, so preco digitado): reconfirmar
  // categoria nao pode reconvergir um preco novo a partir de uma margem que
  // nao existe (o "?? 0" faria isso convergir pro preco de margem zero,
  // sobrescrevendo silenciosamente o preco que o usuario digitou). Em vez
  // disso, recalcula so as taxas/frete pra nova categoria mantendo o preco
  // atual - mesma logica usada na geracao em modo manual
  // (generate-ml-prices/route.ts).
  const isManualPriceResult =
    result.desiredMarginPercent == null && result.suggestedPrice != null;
  // Modo manual (valor desejado): custo e so informativo, nunca entra na
  // formula do preco - pode ser null. Modo margem: custo e um termo real da
  // convergencia (quoteMlPricingMatrix), entao sem custo valido o preco
  // reconvergiria silenciosamente pra break-even (cost=0).
  if (!isManualPriceResult && (result.cost == null || result.cost <= 0)) {
    return NextResponse.json(
      { ok: false, error: "Resultado sem custo válido." },
      { status: 422 }
    );
  }
  const matrix = isManualPriceResult
    ? await evaluateMlPricingMatrix({
        categoryId,
        price: result.suggestedPrice!,
        // cost pode ser null aqui (resultado de modo valor desejado sem
        // custo cadastrado) - so entra pra calcular lucro/margem
        // informativos, nunca pro preco/categoria em si.
        cost: result.cost ?? 0,
        taxPercent: result.taxPercent ?? 0,
        extraPercent: result.extraPercent ?? 0,
        extraFixedFee: result.extraFixedFee ?? 0,
        dimensions: readMlPackageDimensions(raw),
        sellerReputation,
        selectedListingTypeId,
        selectedBuyerFreeShipping
      })
    : await quoteMlPricingMatrix({
        categoryId,
        initialPrice:
          result.currentPrice ??
          result.suggestedPrice ??
          Math.max((result.cost ?? 0) * 2, 10),
        cost: result.cost ?? 0,
        desiredMarginPercent: result.desiredMarginPercent ?? 0,
        taxPercent: result.taxPercent ?? 0,
        extraPercent: result.extraPercent ?? 0,
        extraFixedFee: result.extraFixedFee ?? 0,
        dimensions: readMlPackageDimensions(raw),
        sellerReputation,
        selectedListingTypeId,
        selectedBuyerFreeShipping
      });
  const selected = matrix.selected;
  if (
    selected?.suggestedPrice == null ||
    !Number.isFinite(selected.suggestedPrice)
  ) {
    return NextResponse.json(
      { ok: false, error: selected?.missingContext || "Cotação ML incompleta." },
      { status: 422 }
    );
  }
  const scenarios = matrix.scenarios.flatMap((scenario) =>
    toMlPricingScenarioPersistence(scenario, sellerReputation)
  );
  const now = new Date();
  const observedRevision = result.categoryRevision;

  try {
    const approvalInvalidated = await prisma.$transaction(async (database) => {
      const updated = await database.pricingProductResult.updateMany({
        where: { id: result.id, categoryRevision: observedRevision },
        data: {
          cost: result.cost,
          categoryId,
          categoryName: officialCategory.name,
          categoryPath: JSON.stringify(officialCategory.path),
          categoryStatus: "confirmed_manual",
          categoryConfirmedAt: now,
          categoryRevision: { increment: 1 },
          suggestedPrice: selected.suggestedPrice,
          marketplaceFeePercent: selected.percentageFee,
          marketplaceFeeAmount: selected.saleFeeAmount,
          fixedFeeAmount: selected.fixedFeeAmount,
          shippingCostAmount: selected.shippingCostAmount,
          buyerFreeShipping: selected.buyerFreeShipping,
          listingTypeId: selected.listingTypeId,
          rawMarketplaceFee: selected.quoteMetadata,
          status: "ok",
          error: null
        }
      });
      if (updated.count !== 1) throw new CategoryConflictError();

      await deleteOmittedScenarios(database, result.id, scenarios);
      for (const scenario of scenarios) {
        await database.pricingListingScenario.upsert({
          where: {
            pricingProductResultId_listingTypeId_buyerShippingStatus: {
              pricingProductResultId: result.id,
              listingTypeId: scenario.listingTypeId,
              buyerShippingStatus: scenario.buyerShippingStatus
            }
          },
          create: {
            pricingProductResultId: result.id,
            ...scenario
          },
          update: scenario
        });
      }

      if (!result.productReviewId || !result.pricingRun.projectId) return false;
      const invalidated = await database.marketplacePriceApproval.updateMany({
        where: {
          projectId: result.pricingRun.projectId,
          productReviewId: result.productReviewId,
          marketplace: "mercado_livre",
          status: "approved"
        },
        data: { status: "stale", invalidatedAt: now }
      });
      return invalidated.count > 0;
    });

    return NextResponse.json({
      ok: true,
      result: {
        cost: result.cost,
        categoryId,
        categoryName: officialCategory.name,
        categoryPath: JSON.stringify(officialCategory.path),
        categoryStatus: "confirmed_manual",
        categoryConfirmedAt: now,
        categoryRevision: observedRevision + 1,
        suggestedPrice: selected.suggestedPrice,
        marketplaceFeePercent: selected.percentageFee,
        marketplaceFeeAmount: selected.saleFeeAmount,
        fixedFeeAmount: selected.fixedFeeAmount,
        shippingCostAmount: selected.shippingCostAmount,
        buyerFreeShipping: selected.buyerFreeShipping,
        listingTypeId: selected.listingTypeId,
        scenarios
      },
      approvalInvalidated
    });
  } catch (error) {
    if (error instanceof CategoryConflictError) {
      return NextResponse.json(
        { ok: false, error: "A categoria mudou durante a confirmação." },
        { status: 409 }
      );
    }
    throw error;
  }
}

async function loadAccessibleMlResult(
  context: RouteContext,
  user: Parameters<typeof ensureProjectAccess>[0]
) {
  const { id } = await context.params;
  const result = await prisma.pricingProductResult.findUnique({
    where: { id },
    include: {
      pricingRun: { include: { project: true } },
      productReview: true
    }
  });
  const project = result?.pricingRun.project;
  if (!result || !project || !(await ensureProjectAccess(user, project))) {
    return {
      result: null,
      response: NextResponse.json(
        { ok: false, error: "Resultado não encontrado." },
        { status: 404 }
      )
    };
  }
  if (result.pricingRun.marketplace !== "mercado_livre") {
    return {
      result: null,
      response: NextResponse.json(
        { ok: false, error: "Resultado não pertence ao Mercado Livre." },
        { status: 422 }
      )
    };
  }
  return { result: withCurrentProductCost(result), response: null };
}

async function validateOfficialCategory(categoryId: string) {
  try {
    const response = await meliFetch(
      `/categories/${encodeURIComponent(categoryId)}`,
      {}
    );
    if (!response.ok || !response.body || typeof response.body !== "object") {
      return null;
    }
    const body = response.body as Record<string, unknown>;
    const id = typeof body.id === "string" ? body.id.trim() : "";
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const path = Array.isArray(body.path_from_root)
      ? body.path_from_root.flatMap((entry) => {
          if (!entry || typeof entry !== "object") return [];
          const entryId = (entry as Record<string, unknown>).id;
          const entryName = (entry as Record<string, unknown>).name;
          return typeof entryId === "string" && typeof entryName === "string"
            ? [{ id: entryId.trim(), name: entryName.trim() }]
            : [];
        })
      : [];
    return id === categoryId && name ? { id, name, path } : null;
  } catch {
    return null;
  }
}

async function deleteOmittedScenarios(
  database: {
    pricingListingScenario: {
      deleteMany(args: unknown): Promise<unknown>;
    };
  },
  pricingProductResultId: string,
  persisted: MlPricingScenarioPersistence[]
) {
  const keys = new Set(
    persisted.map((scenario) =>
      `${scenario.listingTypeId}:${scenario.buyerShippingStatus}`
    )
  );
  const omitted = (["gold_special", "gold_pro"] as const).flatMap(
    (listingTypeId) =>
      (["paid_by_buyer", "free"] as const).flatMap((buyerShippingStatus) =>
        keys.has(`${listingTypeId}:${buyerShippingStatus}`)
          ? []
          : [{ listingTypeId, buyerShippingStatus }]
      )
  );
  if (omitted.length === 0) return;
  await database.pricingListingScenario.deleteMany({
    where: {
      pricingProductResultId,
      OR: omitted
    }
  });
}
