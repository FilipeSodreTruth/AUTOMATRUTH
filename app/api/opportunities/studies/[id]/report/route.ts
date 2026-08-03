import { NextResponse } from "next/server";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import {
  buildOpportunityReport,
  opportunityReportFilename
} from "@/lib/opportunities/report";
import { completeOpportunityStudy } from "@/lib/opportunities/complete-study";
import { getSessionUser, isAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return jsonError("Nao autenticado.", 401);
  if (!isAdmin(user)) return jsonError("Apenas administradores podem exportar relatórios.", 403);

  const project = await getCurrentProject(user);
  if (!project) return jsonError("Selecione um projeto.", 400);

  const { id } = await context.params;
  const reportTime = new Date();
  const study = await prisma.sourcingBatch.findFirst({
    where: {
      id,
      projectId: project.id,
      userId: user.id,
      studyType: "catalog_opportunity"
    },
    select: {
      name: true,
      status: true,
      createdAt: true,
      sampleManifest: true,
      items: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          createdAt: true,
          sourceCode: true,
          inputName: true,
          brand: true,
          segment: true,
          garmentType: true,
          demandLevel: true,
          competitionLevel: true,
          priceEvidenceJson: true,
          evidenceConfidence: true,
          conclusion: true,
          conclusionReasons: true,
          researchPrerequisiteHash: true,
          finalistProductReviewId: true,
          evidences: {
            where: {
              source: { in: ["ml_official", "public_page"] },
              OR: [{ staleAt: null }, { staleAt: { gt: reportTime } }]
            },
            select: {
              source: true,
              capturedAt: true,
              prerequisiteHash: true,
              staleAt: true
            }
          },
          comparables: { select: { included: true } }
        }
      }
    }
  });
  if (!study) return jsonError("Estudo nao encontrado.", 404);
  if (study.status !== "completed") {
    return jsonError("O relatório só pode ser exportado quando o estudo estiver concluído.", 409);
  }

  const csv = buildOpportunityReport(study, reportTime);
  return new Response(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${opportunityReportFilename(study)}"`,
      "Cache-Control": "private, no-store",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return jsonError("Nao autenticado.", 401);
  if (!isAdmin(user)) return jsonError("Apenas administradores podem concluir estudos.", 403);

  const project = await getCurrentProject(user);
  if (!project) return jsonError("Selecione um projeto.", 400);

  const { id } = await context.params;
  try {
    const result = await completeOpportunityStudy({
      batchId: id,
      projectId: project.id,
      userId: user.id
    });
    if (result.ok) return NextResponse.json(result);
    return NextResponse.json(result, { status: result.code === "study_not_found" ? 404 : 409 });
  } catch (error) {
    console.error("Falha técnica ao concluir estudo de oportunidades.", error);
    return jsonError("Falha ao concluir o estudo.", 500);
  }
}
