import { AlertTriangle } from "lucide-react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { AppShell } from "@/components/AppShell";
import { StageTrack } from "@/components/dashboard/StageTrack";
import { UnblockProductButton } from "@/components/dashboard/UnblockProductButton";
import { HelpLink } from "@/components/HelpLink";
import { Chip, CountUp, Kicker, Panel, StatTile } from "@/components/hud";
import { getQueueCounts } from "@/lib/product-queue";
import { getCurrentProject } from "@/lib/project-context";
import { marketplaceLabel } from "@/lib/prohibited-products";
import { getSessionUser } from "@/lib/session";
import { workflowStage } from "@/lib/workflow-stage";

export default async function DashboardPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");

  const { counts, firstPendingId, prohibited, lowConfidence } = await getQueueCounts(project.id);
  const stage = workflowStage(counts, { firstPendingId });

  const tiles: Array<[string, number]> = [
    ["A revisar", counts.pendingReview],
    ["Em andamento", counts.readyForAi + counts.generatedTexts + counts.photosToReview + counts.photosGenerating],
    ["Prontos para exportar", counts.readyToExport]
  ];

  return (
    <AppShell>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <Kicker>{project.name}</Kicker>
          <h1 className="mt-1 text-2xl font-bold" style={{ color: "var(--ink)" }}>Progresso</h1>
        </div>
        <HelpLink section="fluxo" />
      </div>

      <Panel variant="showcase" className="mb-6 p-6">
        <StageTrack steps={stage.steps} />
        <p className="mt-5 text-base font-medium" style={{ color: "var(--ink)" }}>{stage.phrase}</p>
        <Link
          className="mt-4 inline-flex h-12 items-center gap-2 rounded-[10px] px-6 text-base font-semibold text-[color:var(--accent-ink)] hover:brightness-110"
          style={{ background: "var(--neon)", boxShadow: "var(--glow)" }}
          href={stage.continueHref}
        >
          {stage.continueLabel}
        </Link>
      </Panel>

      <div className="mb-6 grid gap-3 sm:grid-cols-3">
        {tiles.map(([label, value]) => (
          <StatTile key={label} label={label} value={<CountUp value={value} />} accent={label === "Prontos para exportar"} showcase />
        ))}
      </div>

      {lowConfidence > 0 && (
        <Panel variant="flat" className="mb-6 flex items-center gap-3 p-4" style={{ borderColor: "color-mix(in srgb, var(--warn) 40%, transparent)" }}>
          <AlertTriangle size={18} style={{ color: "var(--warn)" }} />
          <p className="text-sm" style={{ color: "var(--ink)" }}>
            {lowConfidence} produto{lowConfidence === 1 ? "" : "s"} com <b>confiança baixa</b> — confira o anúncio com atenção ao revisar.
          </p>
          <span className="ml-auto"><HelpLink section="confianca" /></span>
        </Panel>
      )}

      {prohibited.length > 0 && (
        <Panel variant="flat" className="mb-6 p-5" style={{ borderColor: "color-mix(in srgb, var(--danger) 45%, transparent)" }}>
          <div className="flex items-center gap-2">
            <AlertTriangle style={{ color: "var(--danger)" }} size={20} />
            <h2 className="text-sm font-bold uppercase tracking-wide" style={{ color: "var(--danger)" }}>
              {prohibited.length} produto{prohibited.length === 1 ? "" : "s"} proibido{prohibited.length === 1 ? "" : "s"} em marketplace
            </h2>
          </div>
          <ul className="mt-3 space-y-1.5">
            {prohibited.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-2 text-sm" style={{ color: "var(--ink)" }}>
                <span className="font-semibold" title={p.prohibitedReason ?? undefined}>{p.originalName}</span>
                {p.sku && <span className="text-xs" style={{ color: "var(--muted)" }}>SKU {p.sku}</span>}
                <Chip tone="danger">
                  {String(p.prohibitedMarketplaces ?? "").split(",").filter(Boolean).map(marketplaceLabel).join(" e ")}
                </Chip>
                <UnblockProductButton productId={p.id} productName={p.originalName} />
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
