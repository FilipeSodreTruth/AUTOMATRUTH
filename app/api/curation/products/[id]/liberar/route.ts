import { NextResponse } from "next/server";
import { buildMlLookupRequest, buildPersistenceFromResolvedPayload, resolveMlLookupToImportPayload } from "@/lib/curation-engine";
import { executeMlLookup } from "@/lib/ml-lookup";
import { fromJsonString, toJsonString } from "@/lib/json";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { logAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

// "Liberar" um produto marcado como proibido (falso positivo do detector de
// palavras-chave - ex.: "tampa do tanque da gasolina" e autopeca, nao combustivel;
// "cachimbo da vela" e a capa do cabo de vela). Limpa o status "prohibited", re-roda
// o lookup do ML a partir do rawSpreadsheetData ja salvo e devolve o produto pra
// fila de curadoria normal. Auditado (product.unblock).
export async function POST(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const product = await prisma.productReview.findUnique({ where: { id } });
  if (!product) return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 });
    }
  }
  if (product.status !== "prohibited") {
    return NextResponse.json({ ok: false, error: "Produto nao esta marcado como proibido." }, { status: 400 });
  }

  const row = fromJsonString<Record<string, any>>(product.rawSpreadsheetData, {}) ?? {};
  const isVariation = product.relationType === "variation";
  const hasLookupData = Boolean(row.LinkAnuncio || row.Nome || row.GTIN);

  try {
    let resolved: any;
    if (isVariation || !hasLookupData) {
      // Variacao ou sem dados pra lookup: libera sem buscar (entra como variacao/pendente).
      resolved = resolveMlLookupToImportPayload(row, {});
    } else {
      const bundle = buildMlLookupRequest(row);
      const ml = await executeMlLookup(bundle as any);
      resolved = resolveMlLookupToImportPayload(row, ml as any);
    }
    const { productData, candidates } = buildPersistenceFromResolvedPayload(resolved);

    const updated = await prisma.productReview.update({
      where: { id },
      data: {
        ...(productData as any),
        prohibitedMarketplaces: null,
        prohibitedReason: null,
        candidates: { deleteMany: {}, create: candidates }
      },
      include: { candidates: true }
    });

    await prisma.webhookLog.create({
      data: {
        productReviewId: id,
        type: "prohibited_released",
        direction: "internal",
        payload: toJsonString({
          previousReason: product.prohibitedReason,
          previousMarketplaces: product.prohibitedMarketplaces,
          candidates: updated.candidates.length
        }),
        status: "success"
      }
    });

    await logAudit(user, {
      action: "product.unblock",
      targetType: "product",
      targetId: id,
      targetName: product.originalName,
      detail: {
        previousReason: product.prohibitedReason,
        previousMarketplaces: product.prohibitedMarketplaces,
        candidates: updated.candidates.length
      }
    });

    return NextResponse.json({
      ok: true,
      productReviewId: id,
      status: updated.status,
      candidates: updated.candidates.length,
      confidence: updated.confidenceLevel
    });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: error instanceof Error ? error.message : "Falha ao liberar produto." },
      { status: 502 }
    );
  }
}
