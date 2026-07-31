import { NextResponse } from "next/server";
import { fromJsonString } from "@/lib/json";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const LIMITE_PADRAO = 50;
const LIMITE_MAX = 500;

// Listagem de produtos de um projeto para integracoes externas (piloto de
// textos). A UI le pelo server component; esta rota existe para quem esta fora.
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });

  const url = new URL(request.url);
  const projectId = url.searchParams.get("projectId") || "";
  if (!projectId) return NextResponse.json({ ok: false, error: "Informe projectId." }, { status: 400 });

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, ownerId: true, deletedAt: true, archivedAt: true }
  });
  // Mesmo criterio de lib/project-context.ts (getCurrentProject): projeto na
  // lixeira ou arquivado conta como nao encontrado.
  if (!project || project.deletedAt || project.archivedAt) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }
  if (!(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Sem acesso a este projeto." }, { status: 403 });
  }

  // Number(...) negativo e "truthy", entao passa direto pelo || acima; o
  // Math.max trava esse caso (limit negativo/zero vira LIMITE_PADRAO no minimo 1).
  // Math.trunc no final garante Int para o Prisma mesmo com limit fracionario
  // (ex.: "1.5"), que sem isso vira erro de validacao em runtime.
  const limitParam = Number(url.searchParams.get("limit") || LIMITE_PADRAO) || LIMITE_PADRAO;
  const limit = Math.trunc(Math.min(Math.max(limitParam, 1), LIMITE_MAX));
  const status = url.searchParams.get("status") || "";

  // "revisado" = tem decisao de revisao e ainda nao tem texto aprovado. Mesmo
  // criterio de app/api/products/generate-all/route.ts.
  const filtroStatus =
    status === "revisado"
      ? {
          decisions: { some: { decision: { in: ["confirmed", "partial_reference", "visual_reference", "manual_source"] } } },
          NOT: { aiGenerations: { some: { status: "ai_approved" } } }
        }
      : status
        ? { status }
        : {};

  const products = await prisma.productReview.findMany({
    where: { projectId, ...filtroStatus },
    include: {
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
      webhookLogs: { where: { type: "vision_observation" }, orderBy: { createdAt: "desc" }, take: 1 }
    },
    orderBy: { createdAt: "asc" },
    take: limit
  });

  return NextResponse.json({
    ok: true,
    products: products.map((product) => {
      const geracao = product.aiGenerations[0];
      const visao = fromJsonString<{ observation?: string | null }>(product.webhookLogs[0]?.payload ?? "", {});
      return {
        id: product.id,
        rowId: product.rowId,
        sku: product.sku,
        parentSku: product.parentSku,
        originalName: product.originalName,
        status: product.status,
        titleSeo: geracao?.titleSeo ?? null,
        descriptionHtml: geracao?.descriptionHtml ?? null,
        spreadsheetData: fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData ?? "", {}),
        visualObservation: visao?.observation ?? null
      };
    })
  });
}
