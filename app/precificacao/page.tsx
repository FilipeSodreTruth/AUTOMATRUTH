import { pendingPrice, priceRequestSelect } from "@/lib/client-price-requests";
import { multiAccess } from "@/lib/bling-multi-access";
import { SalesViability } from "@/components/SalesViability";
import Link from "next/link";
import { LineChart } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { MlPricingPanel } from "@/components/MlPricingPanel";
import {
  PricingMarketplaceTabs,
  type PricingMarketplace
} from "@/components/PricingMarketplaceTabs";
import { ShopeePricingPanel } from "@/components/ShopeePricingPanel";
import { TikTokPricingPanel } from "@/components/TikTokPricingPanel";
import {
  hasWorkspaceAlert,
  isWorkspacePending,
  isWorkspaceReady,
  type PricingWorkspaceResult
} from "@/components/pricing/PricingWorkspace";
import type { ShopeePricingTableResult } from "@/components/ShopeePricingTable";
import type { TikTokPricingTableResult } from "@/components/TikTokPricingTable";
import { PricingImportForm } from "@/components/PricingImportForm";
import { Kicker, Panel } from "@/components/hud";
import { notFound, redirect } from "next/navigation";
import { getCurrentProject } from "@/lib/project-context";
import { toPricingDecision } from "@/lib/pricing-decision-view";
import { toCompetitorSummary } from "@/lib/pricing-competitor-view";
import { shortDate } from "@/lib/utils";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";
import { currentProductCost, withCurrentProductCost, withCurrentScenarioCost } from "@/lib/pricing-current-cost";
import { MISSING_PRODUCT_COST_ERROR } from "@/lib/product-cost";
import { fromJsonString } from "@/lib/json";

type PricingPageProps = {
  searchParams: Promise<{ marketplace?: string; project?: string; product?: string; ajuste?: string }>;
};

export default async function PricingPage({
  searchParams
}: PricingPageProps) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isCliente(user)) redirect("/dashboard");
  const params = await searchParams;
  const marketplace: PricingMarketplace = params.marketplace === "shopee"
    ? "shopee"
    : params.marketplace === "tiktok"
    ? "tiktok"
    : "mercado_livre";
  const currentProject = await getCurrentProject(user);
  const hasProjectHandoff = params.project !== undefined;
  const hasProductHandoff = params.product !== undefined;
  if (hasProjectHandoff !== hasProductHandoff ||
    (hasProjectHandoff && (
      !currentProject ||
      params.project !== currentProject.id ||
      (params.marketplace !== undefined && params.marketplace !== "mercado_livre")
    ))) {
    notFound();
  }

  // Com um projeto aberto, mostra a ultima rodada DESSE PROJETO (visivel pra
  // qualquer um com acesso a ele, nao so quem clicou "Gerar precos ML" -
  // getCurrentProject ja valida o acesso). Sem projeto aberto, mantem o
  // comportamento global de antes: cada usuario ve so as proprias rodadas
  // avulsas (admin ve a mais recente de qualquer usuario).
  const latestRunPromise = prisma.pricingRun.findFirst({
    where: currentProject
      ? { projectId: currentProject.id, marketplace }
      : (isAdmin(user) ? { marketplace } : { userId: user.id, marketplace }),
    orderBy: { createdAt: "desc" },
    include: {
      results: {
        orderBy: [{ rowNumber: "asc" }, { createdAt: "asc" }],
        include: {
          competitors: { orderBy: [{ isValidForPricing: "desc" }, { reviewStatus: "asc" }, { price: "asc" }], take: 30 },
          scenarios: { orderBy: { listingTypeId: "asc" } },
          productReview: {
            select: {
              cost: true,
              rawSpreadsheetData: true,
              blingProductId: true,
              ownImages: true,
              marketplacePriceApprovals: {
                where: { marketplace },
                orderBy: { updatedAt: "desc" },
                take: 1,
                select: {
                  id: true,
                  status: true,
                  approvedPriceCents: true
                }
              }
            }
          }
        }
      }
    }
  });
  const currentMarketplaceConfigPromise = currentProject
    ? prisma.projectMarketplaceConfig?.findUnique({
        where: {
          projectId_marketplace: {
            projectId: currentProject.id,
            marketplace
          }
        },
        select: {
          sellerType: true,
          blingStoreId: true
        }
      }) ?? null
    : null;
  const competitorProductsPromise = currentProject && marketplace === "mercado_livre"
    ? prisma.productReview.findMany({
        where: {
          projectId: currentProject.id,
          OR: [
            { relationType: null },
            { relationType: { not: "variation" } }
          ]
        },
        orderBy: [{ originalName: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          originalName: true,
          sku: true,
          competitorSetAsRoot: {
            select: {
              status: true,
              refreshFlowId: true,
              refreshExpectedCount: true,
              refreshCompletedCount: true,
              lastRefreshedAt: true,
              updatedAt: true,
              selections: {
                orderBy: [{ isActive: "desc" }, { selectedAt: "asc" }],
                select: {
                  id: true,
                  mlItemId: true,
                  sellerId: true,
                  catalogProductId: true,
                  title: true,
                  permalink: true,
                  imageUrl: true,
                  isActive: true,
                  lastCapturedPrice: true,
                  lastCapturedAt: true,
                  lastCaptureStatus: true,
                  refreshFlowId: true,
                  lastRefreshFlowId: true,
                  updatedAt: true
                }
              }
            }
          }
        }
      })
    : [];
  const variationCountsPromise = currentProject && marketplace === "mercado_livre"
    ? prisma.productReview.groupBy({
        by: ["parentSku"],
        where: {
          projectId: currentProject.id,
          relationType: "variation",
          parentSku: { not: null }
        },
        _count: { _all: true }
      })
    : [];

  // A grade de preco manual (ManualPriceGrid) e reaproveitada pelo ML, pelo
  // TikTok Shop e pela Shopee - por isso essa busca nao pode ficar restrita
  // a nenhum subconjunto desses marketplaces, senao a aba correspondente
  // recebe manualPricingProducts=[] e o modo manual la fica com a grade
  // sempre vazia.
  const pricingProductsPromise = currentProject &&
    (marketplace === "mercado_livre" || marketplace === "tiktok" || marketplace === "shopee")
    ? prisma.productReview.findMany({
        where: {
          projectId: currentProject.id,
          OR: [
            { relationType: null },
            { relationType: { not: "variation" } }
          ],
          status: { not: "prohibited" }
        },
        orderBy: [{ originalName: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          sku: true,
          originalName: true,
          price: true,
          cost: true,
          rawSpreadsheetData: true,
          ownImages: true,
          marketplacePriceApprovals: {
            where: { marketplace, projectId: currentProject.id },
            select: priceRequestSelect
          }
        }
      })
    : [];

  // As cinco consultas acima nao dependem uma da outra: em serie a pagina somava
  // cinco idas e voltas ate o Supabase; aqui espera so a mais lenta.
  const [latestRun, currentMarketplaceConfig, competitorProducts, variationCounts, pricingProducts] = await Promise.all([
    latestRunPromise,
    currentMarketplaceConfigPromise,
    competitorProductsPromise,
    variationCountsPromise,
    pricingProductsPromise
  ]);
  const competitorQueue = competitorProducts.map(toCompetitorSummary);
  const variationCountByParentSku = new Map(
    variationCounts.flatMap((group) =>
      group.parentSku == null
        ? []
        : [[group.parentSku, group._count._all] as const])
  );

  const eligibleProductIds = pricingProducts.map((product) => product.id);
  // "Ultima decisao por produto", nao "resultados da ultima rodada" - uma
  // rodada agora pode ser parcial (so os produtos selecionados na tela), e
  // o produto que nao entrou na rodada mais recente nao pode sumir da
  // exibicao. distinct+orderBy desc pega so o PricingProductResult mais
  // recente de cada productReviewId.
  const latestResultByProduct = eligibleProductIds.length > 0
    ? await prisma.pricingProductResult.findMany({
        where: {
          productReviewId: { in: eligibleProductIds },
          pricingRun: { projectId: currentProject!.id, marketplace }
        },
        orderBy: { createdAt: "desc" },
        distinct: ["productReviewId"],
        include: {
          competitors: { orderBy: [{ isValidForPricing: "desc" }, { reviewStatus: "asc" }, { price: "asc" }], take: 30 },
          scenarios: { orderBy: { listingTypeId: "asc" } },
          // sellerType da rodada que gerou ESSE resultado especifico - "ultima
          // decisao por produto" pode vir de rodadas diferentes entre si, entao
          // o drift de config precisa ser calculado por card (Shopee), nao por
          // um unico latestRun.sellerType global (achado Important #2 da
          // revisao da Tarefa 6, fix round 1).
          pricingRun: { select: { sellerType: true } },
          productReview: {
            select: {
              cost: true,
              rawSpreadsheetData: true,
              blingProductId: true,
              ownImages: true,
              marketplacePriceApprovals: {
                where: { marketplace },
                orderBy: { updatedAt: "desc" },
                take: 1,
                select: { id: true, status: true, approvedPriceCents: true }
              }
            }
          }
        }
      })
    : [];

  const results = (latestRun?.results ?? []).map(withCurrentProductCost);
  const suggestedPriceByProductReviewId = new Map(
    results
      .filter((result) => result.productReviewId)
      .map((result) => [result.productReviewId as string, result.suggestedPrice])
  );
  const requests = new Map(pricingProducts.flatMap(p => {
    const approval = p.marketplacePriceApprovals?.[0];
    const change = approval && pendingPrice(approval);
    return change ? [[p.id, { ...change, productId: p.id, focus: params.ajuste === p.id }] as const] : [];
  }));
  const manualPricingProducts = pricingProducts.map((product) => ({
    id: product.id,
    priceRequest: requests.get(product.id),
    sku: product.sku,
    name: product.originalName,
    cost: currentProductCost(product, null),
    defaultPrice: suggestedPriceByProductReviewId.get(product.id) ?? product.price ?? null,
    thumbnail: fromJsonString<string[]>(product.ownImages, [])[0] ?? null
  }));
  const focusedProductId = hasProductHandoff ? params.product! : null;
  if (focusedProductId && !manualPricingProducts.some((product) => product.id === focusedProductId)) {
    notFound();
  }
  // A tentativa sem custo nao e uma decisao: o card usa o cadastro atual e
  // permite gerar novamente, preservando a tentativa original no historico.
  const decidedResults = latestResultByProduct.filter((result) => !(
    result.status === "error" && result.suggestedPrice == null && (result.cost == null || result.cost <= 0)
    && result.error === MISSING_PRODUCT_COST_ERROR
  )).map(r => ({ ...withCurrentProductCost(r), priceRequest: requests.get(r.productReviewId ?? "") }));
  const mlDecidedResults = decidedResults.map((result) => ({
    ...result,
    scenarios: (result.scenarios ?? []).map(scenario => withCurrentScenarioCost(scenario, result.cost)),
    variationCount: result.sku ? variationCountByParentSku.get(result.sku) ?? 0 : 0
  })) as PricingWorkspaceResult[];
  const shopeeDecidedResults = decidedResults as unknown as ShopeePricingTableResult[];
  const tiktokDecidedResults = decidedResults as unknown as TikTokPricingTableResult[];
  const changedCostCount = decidedResults.filter(result => result.costChanged).length;
  const decisions = marketplace === "mercado_livre"
    ? results.map((item) => toPricingDecision(item))
    : [];
  const workspaceSummaryResults = results as unknown as PricingWorkspaceResult[];
  const summary = {
    processed: results.length,
    ready: currentProject
      ? workspaceSummaryResults.filter(isWorkspaceReady).length
      : decisions.filter((item) => item.status === "Pronto").length,
    pending: currentProject
      ? workspaceSummaryResults.filter(isWorkspacePending).length
      : 0,
    alerts: currentProject
      ? workspaceSummaryResults.filter(hasWorkspaceAlert).length
      : decisions.filter((item) => item.status === "Acima do mercado" || item.status === "Prejuizo na mediana" || item.status === "Erro").length
  };
  const flatMarketplaceSummary = {
    processed: latestRun?.totalRows ?? 0,
    ready: latestRun?.okRows ?? results.length,
    skipped: Math.max(
      0,
      (latestRun?.totalRows ?? 0) -
        (latestRun?.okRows ?? results.length) -
        (latestRun?.errorRows ?? 0)
    ),
    failed: latestRun?.errorRows ?? 0
  };
  // Reaproveita margem/imposto/encargos da ultima rodada como valor inicial
  // do painel - sem isso os campos sempre resetavam pro hardcoded 20%/0%.
  // Imposto/encargo extra/frete sao preenchidos igual nos dois modos (margem
  // e manual), entao qualquer resultado "ok" da rodada serve de fonte - se a
  // busca exigisse desiredMarginPercent != null, uma rodada 100% manual (onde
  // esse campo e null de proposito) resetaria esses campos pro hardcoded
  // 0%/pago sem o usuario perceber. So a margem em si nao tem o que
  // reaproveitar quando a rodada foi manual, e formatDefault ja trata
  // null/undefined da mesma forma, entao usar a mesma fonte pra margem e
  // seguro.
  const mlRoundDefaultsSource = results.find(
    (result) => result.status === "ok"
  );
  const mlRoundDefaults = {
    marginPercent: mlRoundDefaultsSource?.desiredMarginPercent,
    taxPercent: mlRoundDefaultsSource?.taxPercent,
    extraPercent: mlRoundDefaultsSource?.extraPercent,
    extraFixedFee: mlRoundDefaultsSource?.extraFixedFee,
    reputation: latestRun?.sellerReputation,
    buyerFreeShipping: mlRoundDefaultsSource?.buyerFreeShipping,
    listingTypeId: mlRoundDefaultsSource?.listingTypeId
  };

  return (
    <AppShell role={user.role}>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <Kicker>PRECIFICAÇÃO</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Decisões de preço</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Veja o retorno esperado, a posição no mercado e o que precisa de revisão.</p>
        </div>
        <Link
          href="/precificacao/historico"
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-3 text-sm font-medium transition-colors hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
        >
          <LineChart size={16} /> Histórico de preços
        </Link>
      </div>

      <Link href="/pre-venda" className="mb-3 inline-block text-sm font-medium text-green-text underline">
        Comparar preços com o cliente em Pré-venda
      </Link>
      <SalesViability />
      <PricingMarketplaceTabs active={marketplace} />

      {changedCostCount > 0 && <p role="status" className="my-4 text-sm" style={{ color: "var(--warn)" }}>
        O custo de {changedCostCount} produto(s) mudou no cadastro. Lucro e margem usam o custo atual.
        Gere a precificação novamente para obter um novo preço com a margem desejada.
      </p>}

      {currentProject ? (
        marketplace === "mercado_livre" ? (
          <MlPricingPanel
            projectId={currentProject.id}
            defaults={mlRoundDefaults}
            manualPricingProducts={manualPricingProducts}
            decidedResults={mlDecidedResults}
            competitorProducts={competitorQueue}
            multiMode={currentProject.erp === "bling" ? multiAccess(currentProject.id) : "off"}
            configuredStoreId={currentMarketplaceConfig?.blingStoreId}
            focusedProductId={focusedProductId}
          />
        ) : marketplace === "shopee" ? (
          <ShopeePricingPanel
            projectId={currentProject.id}
            manualPricingProducts={manualPricingProducts}
            decidedResults={shopeeDecidedResults}
            multiMode={currentProject.erp === "bling" ? multiAccess(currentProject.id) : "off"}
            configuredStoreId={currentMarketplaceConfig?.blingStoreId}
          />
        ) : (
          <TikTokPricingPanel
            projectId={currentProject.id}
            manualPricingProducts={manualPricingProducts}
            decidedResults={tiktokDecidedResults}
            multiMode={currentProject.erp === "bling" ? multiAccess(currentProject.id) : "off"}
            configuredStoreId={currentMarketplaceConfig?.blingStoreId}
          />
        )
      ) : (
        <Panel variant="flat" className="mb-6 p-5 text-sm" style={{ color: "var(--muted)" }}>
          Abra um projeto para gerar preços, acompanhar o mercado e manter concorrentes vinculados.
        </Panel>
      )}

      {latestRun ? (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-x-7 gap-y-3 border-y py-4 text-sm" style={{ borderColor: "var(--line)" }}>
            <p className="mr-auto" style={{ color: "var(--muted)" }}>{latestRun.name || "Última rodada"} · {shortDate(latestRun.createdAt)}</p>
            {marketplace === "mercado_livre" ? (
              <>
                <Summary label="Processados" value={summary.processed} />
                <Summary label="Prontos" value={summary.ready} tone="var(--ok)" />
                {currentProject && <Summary label="Pendentes" value={summary.pending} tone={summary.pending ? "var(--warn)" : undefined} />}
                <Summary label="Alertas" value={summary.alerts} tone={summary.alerts ? "var(--danger)" : undefined} />
              </>
            ) : (
              <>
                <Summary label="Processados" value={flatMarketplaceSummary.processed} />
                <Summary label="Sucesso" value={flatMarketplaceSummary.ready} tone="var(--ok)" />
                <Summary label="Pulados" value={flatMarketplaceSummary.skipped} />
                <Summary label="Falhas" value={flatMarketplaceSummary.failed} tone={flatMarketplaceSummary.failed ? "var(--danger)" : undefined} />
              </>
            )}
          </div>
        </>
      ) : currentProject ? (
        <Panel variant="flat" className="mt-7 p-5 text-sm" style={{ color: "var(--muted)" }}>
          Ainda não há uma rodada {marketplace === "shopee" ? "Shopee" : marketplace === "tiktok" ? "TikTok Shop" : "do Mercado Livre"}. Defina as regras acima e gere a primeira precificação deste projeto.
        </Panel>
      ) : null}

      {marketplace === "mercado_livre" && (
        <>
        </>
      )}

      <details className="mt-8 border-t pt-4" style={{ borderColor: "var(--line)" }} open={!currentProject}>
        <summary className="cursor-pointer text-sm font-semibold" style={{ color: "var(--ink)" }}>Precificar planilha avulsa</summary>
        <div className="mt-4"><PricingImportForm compact={Boolean(currentProject)} /></div>
      </details>
    </AppShell>
  );
}

function Summary({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return <p className="whitespace-nowrap"><span style={{ color: "var(--muted)" }}>{label}</span> <span className="ml-1 tabular-nums font-semibold" style={{ color: tone || "var(--ink)" }}>{value}</span></p>;
}

export const dynamic = "force-dynamic";
