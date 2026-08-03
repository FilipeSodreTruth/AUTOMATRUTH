import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { OpportunityItemDetail } from "@/components/opportunities/OpportunityItemDetail";
import { classifyComparable } from "@/lib/opportunities/comparables";
import { buildCatalogProfile, type ApparelOpportunityProfile } from "@/lib/opportunities/profile";
import { loadOpportunityProfileConfirmationHash } from "@/lib/opportunities/browser-prerequisites";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

function savedProfile(value: string | null, fallback: ApparelOpportunityProfile) {
  try {
    const parsed: unknown = JSON.parse(value ?? "");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as ApparelOpportunityProfile : fallback;
  } catch {
    return fallback;
  }
}

export default async function OpportunityDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (!isAdmin(user)) notFound();
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");
  const { id } = await params;
  const item = await prisma.sourcingItem.findFirst({
    where: {
      id,
      batch: { projectId: project.id, userId: user.id, studyType: "catalog_opportunity" }
    },
    select: {
      id: true, batchId: true, inputName: true, sourceCode: true, brand: true,
      segment: true, garmentType: true, fabricLine: true, sizesJson: true,
      colorsJson: true, rawRow: true, sourcePage: true, photoStatus: true,
      currentPhotoEvidenceHash: true, profileJson: true, categoryId: true,
      categoryStatus: true, demandLevel: true, competitionLevel: true,
      priceEvidenceJson: true, evidenceConfidence: true, conclusion: true,
      conclusionReasons: true, researchStatus: true, researchError: true,
      analyzedAt: true,
      batch: { select: { id: true, name: true, status: true } },
      researchQueries: { orderBy: [{ createdAt: "asc" }, { id: "asc" }], select: { id: true, queryText: true, purpose: true, status: true, error: true, createdAt: true } },
      comparables: { orderBy: [{ included: "desc" }, { capturedAt: "desc" }, { id: "asc" }], select: { id: true, mlItemId: true, mlProductId: true, permalink: true, title: true, price: true, included: true, inclusionReasons: true, exclusionReasons: true, comparisonConfidence: true, reviewedByEmail: true, reviewedAt: true, capturedAt: true } },
      evidences: { orderBy: [{ capturedAt: "desc" }, { id: "asc" }], select: { id: true, source: true, evidenceKey: true, capturedAt: true, staleAt: true } }
    }
  });
  if (!item) notFound();
  const catalogProfile = buildCatalogProfile(item);
  const profile = savedProfile(item.profileJson, catalogProfile);
  const profileConfirmationHash = await loadOpportunityProfileConfirmationHash({
    id: item.id,
    batchId: item.batchId,
    photoStatus: item.photoStatus,
    currentPhotoEvidenceHash: item.currentPhotoEvidenceHash,
    profileJson: item.profileJson,
    researchQueries: item.researchQueries
  });

  return <AppShell role={user.role}><OpportunityItemDetail item={{
    id: item.id,
    batchId: item.batchId,
    batchName: item.batch.name,
    batchStatus: item.batch.status,
    product: item.inputName,
    sourceCode: item.sourceCode,
    sourcePage: item.sourcePage,
    photoStatus: item.photoStatus,
    currentPhotoEvidenceHash: item.currentPhotoEvidenceHash,
    catalogProfile,
    profile,
    profileConfirmationHash,
    categoryId: item.categoryId,
    categoryStatus: item.categoryStatus,
    demandLevel: item.demandLevel,
    competitionLevel: item.competitionLevel,
    priceEvidenceJson: item.priceEvidenceJson,
    evidenceConfidence: item.evidenceConfidence,
    conclusion: item.conclusion,
    conclusionReasons: item.conclusionReasons,
    researchStatus: item.researchStatus,
    researchError: item.researchError,
    analyzedAt: item.analyzedAt?.toISOString() ?? null,
    queries: item.researchQueries,
    comparables: item.comparables.map((row) => ({
      ...row,
      capturedAt: row.capturedAt.toISOString(),
      reviewedAt: row.reviewedAt?.toISOString() ?? null,
      autoDecision: classifyComparable(profile, row),
      manualDecision: typeof row.included === "boolean" && row.reviewedByEmail && row.reviewedAt
        ? {
          included: row.included,
          reason: row.included ? row.inclusionReasons : row.exclusionReasons,
          reviewedByEmail: row.reviewedByEmail,
          reviewedAt: row.reviewedAt.toISOString()
        }
        : null
    })),
    evidences: item.evidences.map((row) => ({ ...row, capturedAt: row.capturedAt.toISOString(), staleAt: row.staleAt?.toISOString() ?? null }))
  }} /></AppShell>;
}
