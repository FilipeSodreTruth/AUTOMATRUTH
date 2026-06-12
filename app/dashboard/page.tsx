import { AppShell } from "@/components/AppShell";
import { CurationBatchBrowserSearch } from "@/components/CurationBatchBrowserSearch";
import { WorkflowActions } from "@/components/dashboard/WorkflowActions";
import { DashboardProductGrid } from "@/components/dashboard/DashboardProductGrid";
import { prisma } from "@/lib/prisma";

export default async function DashboardPage() {
  const [products, counts, firstPending, readyForAi, generatedCount] = await Promise.all([
    prisma.productReview.findMany({
      orderBy: { createdAt: "desc" },
      include: {
        decisions: {
          orderBy: { createdAt: "desc" },
          take: 1,
          include: { candidate: true }
        },
        candidates: { orderBy: [{ score: "desc" }, { createdAt: "desc" }], take: 1 },
        aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 }
      }
    }),
    prisma.productReview.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.productReview.findFirst({ where: { status: "pending_review" }, orderBy: { createdAt: "asc" }, select: { id: true } }),
    prisma.productReview.count({
      where: {
        decisions: { some: { decision: { in: ["confirmed", "partial_reference", "visual_reference", "manual_source"] } } },
        NOT: { aiGenerations: { some: { status: { in: ["ai_generated", "ai_approved"] } } } }
      }
    }),
    prisma.productReview.count({ where: { aiGenerations: { some: { status: { in: ["ai_generated", "ai_approved"] } } } } })
  ]);
  const count = Object.fromEntries(counts.map((item) => [item.status, item._count._all]));
  const lowConfidence = await prisma.productReview.count({
    where: {
      relationType: { not: "variation" },
      OR: [{ confidenceLevel: "baixa" }, { scoreChosen: { lt: 65 } }]
    }
  });

  const cards = [
    ["Produtos pendentes", count.pending_review ?? 0],
    ["Produto revisado", (count.confirmed ?? 0) + (count.partial_reference ?? 0) + (count.visual_reference ?? 0) + (count.manual_source ?? 0) + (count.ignored_ml ?? 0)],
    ["Texto gerado", count.ai_generated ?? 0],
    ["Texto aprovado", count.ai_approved ?? 0],
    ["Baixa confianca", lowConfidence],
    ["Variações", count.variation_no_ml ?? 0],
    ["Prontos para exportar", (count.ai_approved ?? 0) + (count.ready_to_export ?? 0)]
  ];

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Dashboard operacional</h1>
        <p className="mt-1 text-sm text-slate-600">Fila de revisao humana entre planilha, Mercado Livre, IA e exportacao.</p>
      </div>
      <div className="mb-6 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-soft">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
          {cards.map(([label, value]) => (
            <div key={label} className="border-slate-100 lg:border-r lg:last:border-r-0">
              <p className="text-xs font-semibold uppercase text-slate-500">{label}</p>
              <p className="mt-1 text-2xl font-bold text-slate-950">{value}</p>
            </div>
          ))}
        </div>
      </div>
      <WorkflowActions firstPendingId={firstPending?.id} readyForAi={readyForAi} generatedCount={generatedCount} />
      <div className="mb-6 flex justify-end">
        <CurationBatchBrowserSearch />
      </div>
      <DashboardProductGrid products={products} />
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
