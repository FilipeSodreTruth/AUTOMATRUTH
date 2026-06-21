import { NextResponse } from "next/server";
import { buildBlingProductPayload, type ExportProduct } from "@/lib/bling-api-export";
import { getBlingConnectionStatus } from "@/lib/bling-client";
import { setBlingStock, upsertBlingProduct } from "@/lib/bling-products";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

const INCLUDE = {
  aiGenerations: { orderBy: { createdAt: "desc" as const }, take: 1 },
  decisions: { orderBy: { createdAt: "desc" as const }, take: 1 },
  candidates: true,
  images: true
};

const EXPORTABLE_WHERE = {
  OR: [
    { status: "ai_generated" },
    { status: "ai_approved" },
    { status: "ready_to_export" },
    { aiGenerations: { some: { status: { in: ["ai_generated", "ai_approved"] } } } }
  ]
};

// Lista os produtos exportaveis do projeto + status da conexao com o Bling.
export async function GET() {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const connection = await getBlingConnectionStatus(project.id);
  const products = await prisma.productReview.findMany({
    where: { projectId: project.id, relationType: { not: "variation" }, ...EXPORTABLE_WHERE },
    select: { id: true, originalName: true, sku: true },
    orderBy: { createdAt: "asc" }
  });

  return NextResponse.json({
    ok: true,
    connected: connection.connected,
    products: products.map((p) => ({ id: p.id, name: p.originalName }))
  });
}

// Exporta UM produto (com suas variacoes) para o Bling, OU finaliza o lote.
export async function POST(request: Request) {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const body = await request.json().catch(() => ({}));

  // Finaliza: registra a exportacao no historico do projeto.
  if (body?.finalize) {
    const applied = Number(body.applied) || 0;
    const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
    await prisma.exportRecord.create({
      data: { projectId: project.id, userId: user?.id ?? null, productCount: applied, fileName: `bling-api-${stamp}`, filePath: null }
    });
    return NextResponse.json({ ok: true });
  }

  const productId = String(body?.productId || "");
  const mode: "update" | "skip" | "create" = ["update", "skip", "create"].includes(body?.mode) ? body.mode : "update";
  if (!productId) return NextResponse.json({ ok: false, error: "productId obrigatorio." }, { status: 400 });

  const parent = (await prisma.productReview.findFirst({
    where: { id: productId, projectId: project.id },
    include: INCLUDE
  })) as ExportProduct | null;
  if (!parent) return NextResponse.json({ ok: false, error: "Produto nao encontrado neste projeto." }, { status: 404 });

  const variations = parent.sku
    ? ((await prisma.productReview.findMany({
        where: { projectId: project.id, relationType: "variation", parentSku: parent.sku },
        include: INCLUDE,
        orderBy: { createdAt: "asc" }
      })) as ExportProduct[])
    : [];

  try {
    const payload = buildBlingProductPayload(parent, variations);
    if (!payload.codigo) {
      return NextResponse.json({ ok: false, productId, name: parent.originalName, error: "Produto sem SKU/codigo." });
    }

    const result = await upsertBlingProduct(payload, mode, project.id);
    if (!result.ok) {
      return NextResponse.json({ ok: false, productId, name: parent.originalName, error: result.error });
    }

    // Estoque do pai (best-effort, nao derruba a exportacao).
    let stockSet = false;
    if (result.blingId && result.action !== "skipped" && parent.stock != null) {
      stockSet = await setBlingStock(result.blingId, parent.stock, project.id);
    }

    return NextResponse.json({
      ok: true,
      productId,
      name: parent.originalName,
      codigo: payload.codigo,
      action: result.action,
      blingId: result.blingId,
      images: payload.midia?.imagens.imagensURL.length ?? 0,
      variations: variations.length,
      stockSet
    });
  } catch (error) {
    return NextResponse.json({ ok: false, productId, name: parent.originalName, error: error instanceof Error ? error.message : "Falha ao exportar." });
  }
}
