import Link from "next/link";
import { LineChart } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { MlPricingPanel } from "@/components/MlPricingPanel";
import { PricingBatchBrowserSearch } from "@/components/PricingBatchBrowserSearch";
import {
  PricingCompetitorSetQueue,
  type PricingCompetitorProductSummary
} from "@/components/PricingCompetitorSetQueue";
import { PricingImportForm } from "@/components/PricingImportForm";
import { PricingResultCard } from "@/components/PricingResultCard";
import { PricingResetButton } from "@/components/PricingResetButton";
import { Kicker, Panel, StatTile } from "@/components/hud";
import { redirect } from "next/navigation";
import { getCurrentProject } from "@/lib/project-context";
import { money, shortDate } from "@/lib/utils";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export default async function PricingPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const currentProject = await getCurrentProject(user);

  // Com um projeto aberto, mostra a ultima rodada DESSE PROJETO (visivel pra
  // qualquer um com acesso a ele, nao so quem clicou "Gerar precos ML" -
  // getCurrentProject ja valida o acesso). Sem projeto aberto, mantem o
  // comportamento global de antes: cada usuario ve so as proprias rodadas
  // avulsas (admin ve a mais recente de qualquer usuario).
  const latestRun = await prisma.pricingRun.findFirst({
    where: currentProject ? { projectId: currentProject.id } : (isAdmin(user) ? {} : { userId: user.id }),
    orderBy: { createdAt: "desc" },
    include: {
      results: {
        orderBy: [{ rowNumber: "asc" }, { createdAt: "asc" }],
        include: { competitors: { orderBy: [{ isValidForPricing: "desc" }, { reviewStatus: "asc" }, { price: "asc" }], take: 30 } }
      }
    }
  });
  const competitorProducts = currentProject
    ? await prisma.productReview.findMany({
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
                  updatedAt: true
                }
              }
            }
          }
        }
      })
    : [];
  const competitorQueue = competitorProducts.map(toCompetitorSummary);

  const results = latestRun?.results ?? [];
  const okResults = results.filter((item) => item.status === "ok");
  const suggestedPrices = okResults.map((item) => item.suggestedPrice).filter((value): value is number => typeof value === "number");

  return (
    <AppShell>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <Kicker>PRECIFICAÇÃO</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Precificação por planilha</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Importe produtos e custos; a categoria e a taxa do Mercado Livre são buscadas automaticamente, e as regras de imposto, taxa extra e margem são aplicadas na tela.</p>
        </div>
        <Link
          href="/precificacao/historico"
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full border px-3 text-sm font-medium transition-colors hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
        >
          <LineChart size={16} /> Histórico de preços
        </Link>
      </div>

      {currentProject ? (
        <MlPricingPanel projectId={currentProject.id} />
      ) : (
        <Panel variant="flat" className="mb-6 p-5 text-sm" style={{ color: "var(--muted)" }}>
          Abra um projeto para gerar os preços ML dos produtos dele (a partir da planilha com a coluna Custo).
        </Panel>
      )}

      <PricingImportForm />

      {currentProject && <PricingCompetitorSetQueue products={competitorQueue} />}

      <div className="mt-8">
        <div className="mb-3 flex flex-wrap items-end gap-2">
          <div className="mr-auto">
            <h2 className="text-lg font-semibold" style={{ color: "var(--ink)" }}>Última rodada</h2>
            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
              {latestRun ? `${latestRun.name || "Rodada"} · ${shortDate(latestRun.createdAt)}` : "Nenhuma rodada processada ainda."}
            </p>
          </div>
          {latestRun && <PricingBatchBrowserSearch />}
          {latestRun && <PricingResetButton />}
        </div>

        {latestRun && (
          <>
            <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatTile label="Produtos" value={results.length} />
              <StatTile label="OK" value={latestRun.okRows} accent />
              <StatTile label="Falhas" value={latestRun.errorRows} />
              <StatTile label="Preço sugerido médio" value={money(average(suggestedPrices))} />
            </div>

            <div className="grid gap-3 xl:grid-cols-2">
              {results.map((item) => (
                <PricingResultCard key={item.id} result={item} />
              ))}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}

function average(values: number[]) {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

type CompetitorQueueProduct = {
  id: string;
  originalName: string;
  sku: string | null;
  competitorSetAsRoot: {
    status: string;
    lastRefreshedAt: Date | null;
    updatedAt: Date;
    selections: Array<{
      id: string;
      mlItemId: string;
      sellerId: string | null;
      catalogProductId: string | null;
      title: string | null;
      permalink: string | null;
      imageUrl: string | null;
      isActive: boolean;
      lastCapturedPrice: number | null;
      lastCapturedAt: Date | null;
      lastCaptureStatus: string;
      updatedAt: Date;
    }>;
  } | null;
};

function toCompetitorSummary(product: CompetitorQueueProduct): PricingCompetitorProductSummary {
  const competitorSet = product.competitorSetAsRoot;
  const selections = competitorSet?.selections || [];
  const activeSelections = selections.filter((selection) => selection.isActive);
  const capturedPrices = activeSelections
    .map((selection) => selection.lastCapturedPrice)
    .filter((price): price is number => typeof price === "number");
  const productName = product.originalName.trim() || product.sku?.trim() || "Produto";

  return {
    productId: product.id,
    productName,
    hasSuccessfulRefresh: Boolean(
      activeSelections.some((selection) =>
        (selection.lastCaptureStatus === "updated" || selection.lastCaptureStatus === "captured") &&
        typeof selection.lastCapturedPrice === "number"
      )
    ),
    competitorSet: {
      rootProductId: product.id,
      rootProductName: productName,
      status: competitorSet?.status || "needs_review",
      lastRefreshedAt: competitorSet?.lastRefreshedAt?.toISOString() || null,
      version: competitorSet ? latestCompetitorVersion(competitorSet) : null,
      hasSuccessfulRefresh: Boolean(
        activeSelections.some((selection) =>
          (selection.lastCaptureStatus === "updated" || selection.lastCaptureStatus === "captured") &&
          typeof selection.lastCapturedPrice === "number"
        )
      ),
      activeCount: activeSelections.length,
      capturedAverage: average(capturedPrices),
      selections: selections.map((selection) => ({
        ...selection,
        lastCapturedAt: selection.lastCapturedAt?.toISOString() || null
      }))
    }
  };
}

function latestCompetitorVersion(competitorSet: NonNullable<CompetitorQueueProduct["competitorSetAsRoot"]>) {
  return new Date(Math.max(
    competitorSet.updatedAt.getTime(),
    ...competitorSet.selections.map((selection) => selection.updatedAt.getTime())
  )).toISOString();
}

export const dynamic = "force-dynamic";
