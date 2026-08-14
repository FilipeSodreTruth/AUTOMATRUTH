import { NextResponse } from "next/server";
import { buildMlLookupRequest, buildPersistenceFromResolvedPayload, resolveMlLookupToImportPayload } from "@/lib/curation-engine";
import { executeMlLookup } from "@/lib/ml-lookup";
import { fromJsonString } from "@/lib/json";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Re-roda SO o lookup do ML a partir do rawSpreadsheetData ja salvo (tem o
// LinkAnuncio) e atualiza SO os candidatos da API - preservando a curadoria
// (status, descricao, imagens) e os candidatos da extensao. Serve para projetos
// antigos onde o link /up/ nao casava antes do fix. PULA produto ja com anuncio
// confirmado (decision.candidateId) e variacoes.
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const product = await prisma.productReview.findUnique({
    where: { id },
    include: { decisions: { orderBy: { createdAt: "desc" }, take: 1 } }
  });
  if (!product) return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 });
    }
  }

  if (product.relationType === "variation") return NextResponse.json({ ok: true, skipped: true, reason: "variacao" });
  // Anuncio ja confirmado: nao mexe (preserva a curadoria).
  if (product.decisions[0]?.candidateId) return NextResponse.json({ ok: true, skipped: true, reason: "ja_confirmado" });

  const row = fromJsonString<Record<string, any>>(product.rawSpreadsheetData, {});
  if (!row || (!row.LinkAnuncio && !row.Nome && !row.GTIN)) {
    return NextResponse.json({ ok: true, skipped: true, reason: "sem_dados" });
  }

  try {
    const bundle = buildMlLookupRequest(row);
    const ml = await executeMlLookup(bundle as any);
    const resolved = resolveMlLookupToImportPayload(row, ml as any);
    const { candidates } = buildPersistenceFromResolvedPayload(resolved as any);

    // Sem candidato novo: NAO apaga os existentes (evita piorar).
    if (!candidates.length) {
      return NextResponse.json({ ok: true, skipped: true, reason: "sem_resultado" });
    }

    // Substitui so os candidatos da API; mantem os da extensao.
    await prisma.$transaction([
      prisma.mercadoLivreCandidate.deleteMany({
        where: { productReviewId: id, sourceType: { notIn: ["extension", "extension_search"] } }
      }),
      prisma.mercadoLivreCandidate.createMany({
        data: candidates.map((candidate: any) => ({ ...candidate, productReviewId: id }))
      })
    ]);

    return NextResponse.json({
      ok: true,
      candidates: candidates.length,
      confidence: (resolved as any).nivel_confianca ?? null,
      matched: true
    });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Falha no re-lookup." }, { status: 502 });
  }
}
