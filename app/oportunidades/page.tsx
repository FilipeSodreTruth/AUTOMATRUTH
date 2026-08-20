import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Kicker } from "@/components/hud";
import { OpportunityWorkbench, type OpportunityStudyView } from "@/components/opportunities/OpportunityWorkbench";
import { MarketScanPanel, type MarketScanView } from "@/components/opportunities/MarketScanPanel";
import { CompetitivenessPanel } from "@/components/opportunities/CompetitivenessPanel";
import { SCAN_STUDY_TYPE } from "@/lib/opportunities/scan-constants";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

function parseManifest(value: string | null): OpportunityStudyView["manifest"] {
  try {
    const parsed: unknown = JSON.parse(value ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry) => {
      if (!entry || typeof entry !== "object") return [];
      const row = entry as Record<string, unknown>;
      if (typeof row.sourceCode !== "string" || typeof row.sampleOrder !== "number" || typeof row.stratum !== "string" || typeof row.sampleReason !== "string") return [];
      return [{ sourceCode: row.sourceCode, sampleOrder: row.sampleOrder, stratum: row.stratum, sampleReason: row.sampleReason }];
    });
  } catch {
    return [];
  }
}

function priceLabel(value: string | null) {
  try {
    const parsed = JSON.parse(value ?? "null") as { median?: unknown; min?: unknown; max?: unknown } | null;
    if (!parsed) return null;
    const money = (amount: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(amount);
    if (typeof parsed.median === "number" && Number.isFinite(parsed.median)) return `Mediana ${money(parsed.median)}`;
    if (typeof parsed.min === "number" && typeof parsed.max === "number" && Number.isFinite(parsed.min) && Number.isFinite(parsed.max)) return `${money(parsed.min)}–${money(parsed.max)}`;
    return null;
  } catch {
    return null;
  }
}

export default async function OpportunitiesPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!isAdmin(user)) notFound();
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");

  const records = await prisma.sourcingBatch.findMany({
    where: { projectId: project.id, userId: user.id, studyType: "catalog_opportunity" },
    orderBy: { createdAt: "desc" },
    select: {
      id: true, name: true, status: true, targetCount: true, sourceFileName: true,
      sampleManifest: true, createdAt: true,
      items: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true, batchId: true, inputName: true, sourceCode: true,
          demandLevel: true, competitionLevel: true, priceEvidenceJson: true,
          evidenceConfidence: true, conclusion: true, researchStatus: true,
          photoStatus: true, profileJson: true
        }
      }
    }
  });
  const studies: OpportunityStudyView[] = records.map((study) => ({
    id: study.id,
    name: study.name,
    status: study.status,
    sourceFileName: study.sourceFileName,
    createdAt: study.createdAt.toISOString(),
    targetCount: study.targetCount,
    manifest: parseManifest(study.sampleManifest),
    items: study.items.map((item) => ({
      id: item.id,
      batchId: item.batchId,
      product: item.inputName,
      sourceCode: item.sourceCode,
      demandLevel: item.demandLevel,
      competitionLevel: item.competitionLevel,
      priceObserved: priceLabel(item.priceEvidenceJson),
      confidence: item.evidenceConfidence,
      conclusion: item.conclusion,
      researchStatus: item.researchStatus,
      photoStatus: item.photoStatus,
      hasProfile: Boolean(item.profileJson)
    }))
  }));

  // Varreduras de mercado: mesmo projeto, studyType proprio. Ficam num painel
  // separado porque nao tem a cadeia de evidencia do estudo de 30 (foto e perfil
  // confirmados) - misturar as duas na mesma tabela sugeriria um rigor que a
  // varredura nao tem.
  const scanRecords = await prisma.sourcingBatch.findMany({
    where: { projectId: project.id, userId: user.id, studyType: SCAN_STUDY_TYPE },
    orderBy: { createdAt: "desc" },
    take: 10,
    select: {
      id: true, name: true, createdAt: true,
      items: { select: { researchStatus: true, _count: { select: { comparables: true } } } }
    }
  });
  const scans: MarketScanView[] = scanRecords.map((scan) => ({
    id: scan.id,
    name: scan.name,
    createdAt: scan.createdAt.toISOString(),
    total: scan.items.length,
    pendentes: scan.items.filter((item) => item.researchStatus !== "done").length,
    comConcorrentes: scan.items.filter((item) => item._count.comparables > 0).length
  }));

  return (
    <AppShell role={user.role}>
      <header className="mb-6">
        <Kicker>OPORTUNIDADES · MERCADO LIVRE</Kicker>
        <h1 className="mt-1 font-serif text-3xl">Bancada de pesquisa auditável</h1>
        <p className="mt-1 max-w-3xl text-sm" style={{ color: "var(--muted)" }}>Prepare a amostra de 30 produtos, confirme as fotos e revise cada conclusão com sua fonte. Ausências e pendências permanecem visíveis.</p>
      </header>
      <MarketScanPanel scans={scans} />
      {scans[0] && <div className="mt-6"><CompetitivenessPanel studyId={scans[0].id} /></div>}
      <div className="mt-6"><OpportunityWorkbench studies={studies} /></div>
    </AppShell>
  );
}
