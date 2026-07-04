import { AlertTriangle } from "lucide-react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { BlingProjectPanel } from "@/components/BlingProjectPanel";
import { BlingTagInput } from "@/components/BlingTagInput";
import { BulkEnrichButton } from "@/components/BulkEnrichButton";
import { RelookupButton } from "@/components/RelookupButton";
import { RobotImagesPanel } from "@/components/RobotImagesPanel";
import { WorkflowActions } from "@/components/dashboard/WorkflowActions";
import { DashboardProductGrid } from "@/components/dashboard/DashboardProductGrid";
import { UnblockProductButton } from "@/components/dashboard/UnblockProductButton";
import { CountUp, Kicker, Panel, StatTile } from "@/components/hud";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { marketplaceLabel } from "@/lib/prohibited-products";
import { getSessionUser } from "@/lib/session";

export default async function DashboardPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");
  const inProject = { projectId: project.id };

  const productInclude = {
    decisions: { orderBy: { createdAt: "desc" as const }, take: 1, include: { candidate: true } },
    candidates: { orderBy: [{ score: "desc" as const }, { createdAt: "desc" as const }], take: 1 },
    aiGenerations: { orderBy: { createdAt: "desc" as const }, take: 1 },
    images: { select: { status: true } }
  };

  // Pais + produtos simples (asc = mesma ordem da navegacao prev/next).
  const baseProducts = await prisma.productReview.findMany({
    where: { ...inProject, relationType: { not: "variation" } },
    orderBy: { createdAt: "asc" },
    include: productInclude
  });

  // Variacoes ENTRAM na fila quando o pai NAO clona ("Clonar dados do pai" = Nao):
  // cada variacao gera a propria descricao. Pai que clona (Sim) -> so o pai aparece.
  const nonCloningParentSkus = baseProducts
    .filter((p) => p.relationType === "parent" && !p.cloneParentData && p.sku)
    .map((p) => p.sku as string);
  const shownVariations = nonCloningParentSkus.length
    ? await prisma.productReview.findMany({
        where: { ...inProject, relationType: "variation", parentSku: { in: nonCloningParentSkus } },
        orderBy: { createdAt: "asc" },
        include: productInclude
      })
    : [];
  const variationsByParentSku = new Map<string, typeof shownVariations>();
  for (const v of shownVariations) {
    if (!v.parentSku) continue;
    variationsByParentSku.set(v.parentSku, [...(variationsByParentSku.get(v.parentSku) ?? []), v]);
  }
  // Cada pai seguido das suas variacoes (quando o pai nao clona).
  const products = baseProducts.flatMap((p) =>
    p.relationType === "parent" && p.sku && variationsByParentSku.has(p.sku)
      ? [p, ...(variationsByParentSku.get(p.sku) ?? [])]
      : [p]
  );

  // Produtos com FOTO gerada aguardando revisao (mesma categoria "review" do filtro
  // de imagens do grid): tem imagem pending_review/aprovada parcial, e nao "minhas fotos".
  const photosToReview = products.filter((p) => {
    if (p.useOwnImages) return false;
    const visible = (p.images ?? []).filter((i) => i.status !== "rejected");
    const approved = visible.filter((i) => i.status === "approved").length;
    const pending = visible.filter((i) => i.status === "pending_review").length;
    if (approved >= 4) return false;
    return pending > 0 || approved > 0;
  }).length;

  const [counts, firstPending, readyForAi, generatedCount, prohibitedProducts] = await Promise.all([
    prisma.productReview.groupBy({ by: ["status"], _count: { _all: true }, where: inProject }),
    prisma.productReview.findFirst({ where: { ...inProject, status: "pending_review" }, orderBy: { createdAt: "asc" }, select: { id: true } }),
    prisma.productReview.count({
      where: {
        ...inProject,
        decisions: { some: { decision: { in: ["confirmed", "partial_reference", "visual_reference", "manual_source"] } } },
        NOT: { aiGenerations: { some: { status: { in: ["ai_generated", "ai_approved"] } } } }
      }
    }),
    prisma.productReview.count({ where: { ...inProject, aiGenerations: { some: { status: { in: ["ai_generated", "ai_approved"] } } } } }),
    prisma.productReview.findMany({
      where: { ...inProject, status: "prohibited" },
      orderBy: { createdAt: "desc" },
      select: { id: true, originalName: true, sku: true, prohibitedMarketplaces: true, prohibitedReason: true }
    })
  ]);
  const count = Object.fromEntries(counts.map((item) => [item.status, item._count._all]));
  const lowConfidence = await prisma.productReview.count({
    where: {
      ...inProject,
      relationType: { not: "variation" },
      status: { not: "prohibited" },
      OR: [{ confidenceLevel: "baixa" }, { scoreChosen: { lt: 65 } }]
    }
  });

  const cards: Array<[string, number]> = [
    ["Produtos pendentes", count.pending_review ?? 0],
    ["Produto revisado", (count.confirmed ?? 0) + (count.partial_reference ?? 0) + (count.visual_reference ?? 0) + (count.manual_source ?? 0) + (count.ignored_ml ?? 0)],
    ["Texto gerado", count.ai_generated ?? 0],
    ["Texto aprovado", count.ai_approved ?? 0],
    ["Baixa confianca", lowConfidence],
    ["Variações", count.variation_no_ml ?? 0],
    ["Prontos para exportar", (count.ai_approved ?? 0) + (count.ready_to_export ?? 0)]
  ];

  // Variacoes prontas para gerar (pai confirmado, nao clona, variacao sem texto):
  // entram no contador de "Gerar descricoes" para o botao nao ficar desabilitado.
  const QUALIFY_DECISIONS = new Set(["confirmed", "partial_reference", "visual_reference", "manual_source"]);
  const qualifyingParentSkus = new Set(
    baseProducts
      .filter((p) => p.relationType === "parent" && !p.cloneParentData && p.sku && QUALIFY_DECISIONS.has(p.decisions[0]?.decision ?? ""))
      .map((p) => p.sku as string)
  );
  const variationsReadyForAi = shownVariations.filter(
    (v) => v.parentSku && qualifyingParentSkus.has(v.parentSku) && !["ai_generated", "ai_approved"].includes(v.aiGenerations[0]?.status ?? "")
  ).length;
  const totalReadyForAi = readyForAi + variationsReadyForAi;

  return (
    <AppShell>
      <div className="mb-6">
        <Kicker>{project.name}</Kicker>
        <h1 className="mt-1 text-2xl font-bold" style={{ color: "var(--ink)" }}>Central de Operações</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Projeto: <a className="font-semibold hover:underline" style={{ color: "var(--ink)" }} href="/projects">{project.name}</a> · Fila de revisao humana entre planilha, Mercado Livre, IA e exportacao.
        </p>
      </div>
      {prohibitedProducts.length > 0 && (
        <Panel variant="flat" className="mb-6 p-5" style={{ borderColor: "color-mix(in srgb, var(--danger) 45%, transparent)" }}>
          <div className="flex items-center gap-2">
            <AlertTriangle style={{ color: "var(--danger)" }} size={22} />
            <h2 className="text-base font-bold uppercase tracking-wide" style={{ color: "var(--danger)" }}>
              {prohibitedProducts.length} produto{prohibitedProducts.length === 1 ? "" : "s"} proibido{prohibitedProducts.length === 1 ? "" : "s"} em marketplace
            </h2>
          </div>
          <p className="mt-1 text-sm" style={{ color: "var(--ink)" }}>
            Estes produtos foram ignorados pelo fluxo de curadoria e nao serao precificados, gerados nem exportados.
          </p>
          <ul className="mt-3 space-y-2">
            {prohibitedProducts.map((product) => (
              <li
                key={product.id}
                className="rounded-md border px-3 py-2 text-sm"
                style={{ borderColor: "color-mix(in srgb, var(--danger) 30%, transparent)", background: "var(--panel)" }}
              >
                <span className="font-semibold" style={{ color: "var(--ink)" }}>{product.originalName}</span>
                {product.sku && <span className="ml-2 text-xs" style={{ color: "var(--muted)" }}>SKU {product.sku}</span>}
                <span
                  className="ml-2 inline-flex rounded-full px-2 py-0.5 text-xs font-bold text-white"
                  style={{ background: "var(--danger)" }}
                >
                  Proibido: {String(product.prohibitedMarketplaces ?? "").split(",").filter(Boolean).map(marketplaceLabel).join(" e ")}
                </span>
                <UnblockProductButton productId={product.id} productName={product.originalName} />
                {product.prohibitedReason && <p className="mt-1 text-xs" style={{ color: "var(--danger)" }}>{product.prohibitedReason}</p>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <div className="mb-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {cards.map(([label, value]) => (
          <StatTile
            key={label}
            label={label}
            value={<CountUp value={value} />}
            accent={label === "Prontos para exportar"}
            showcase
          />
        ))}
      </div>
      <WorkflowActions firstPendingId={firstPending?.id} readyForAi={totalReadyForAi} generatedCount={generatedCount} projectName={project.name} photosToReview={photosToReview} />
      <RobotImagesPanel />
      <div className="mb-6">
        <BlingProjectPanel collapsible />
      </div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-6">
        <div className="flex flex-col gap-3">
          <BulkEnrichButton products={products.map((p) => ({ id: p.id, name: p.originalName }))} />
          <RelookupButton products={products.map((p) => ({ id: p.id, name: p.originalName }))} />
        </div>
        <div className="flex flex-wrap items-start gap-4">
          <BlingTagInput projectId={project.id} initialTag={project.blingTag ?? ""} />
          <p className="max-w-xs text-xs" style={{ color: "var(--muted)" }}>
            Para <strong>enviar pro Bling</strong> ou <strong>baixar a planilha</strong>, selecione os produtos na lista abaixo (caixinhas) e use os botoes que aparecem.
          </p>
        </div>
      </div>
      <DashboardProductGrid products={products} />
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
