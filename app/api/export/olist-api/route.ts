import { NextResponse } from "next/server";
import { buildOlistProductPayload, type ExportProduct } from "@/lib/olist-api-export";
import { getOlistConnectionStatus } from "@/lib/olist-client";
import { setOlistStock, upsertOlistProduct } from "@/lib/olist-products";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { toJsonString } from "@/lib/json";
import { normalizeErp } from "@/lib/erp";
import { missingRequiredImages } from "@/lib/erp-export-shared";

export const dynamic = "force-dynamic";

const INCLUDE = {
  project: { select: { imageSet: true, owner: { select: { clientAccountId: true } } } },
  aiGenerations: { orderBy: { createdAt: "desc" as const }, take: 1 },
  decisions: { orderBy: { createdAt: "desc" as const }, take: 1 },
  candidates: true,
  images: true,
};

const EXPORTABLE_WHERE = {
  OR: [
    { status: "ai_generated" },
    { status: "ai_approved" },
    { status: "ready_to_export" },
    // Produtos PULADOS (sem info p/ titulo/descricao): exportaveis tambem, vao pro
    // Tiny marcados com "REVISAR" no nome (ver buildOlistProductPayload).
    { status: "ignored_ml" },
    { aiGenerations: { some: { status: { in: ["ai_generated", "ai_approved"] } } } }
  ]
};

// Lista os produtos exportaveis do projeto + status da conexao com o Olist.
export async function GET() {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const connection = await getOlistConnectionStatus(project.id);
  const products = await prisma.productReview.findMany({
    where: { projectId: project.id, relationType: { not: "variation" }, ...EXPORTABLE_WHERE },
    select: {
      id: true, originalName: true, sku: true, ownImages: true,
      project: { select: { imageSet: true, owner: { select: { clientAccountId: true } } } },
      images: { select: { slot: true, status: true, publicUrl: true } },
    },
    orderBy: { createdAt: "asc" }
  });

  // Devolve TODOS os produtos exportaveis por status (nao filtra os bloqueados por
  // foto em silencio) - cada um leva o motivo do bloqueio, se houver, pro operador
  // ver exatamente o que falta em vez do produto so sumir da lista.
  return NextResponse.json({
    ok: true,
    connected: connection.connected,
    products: products.map((p) => ({ id: p.id, name: p.originalName, missingImages: missingRequiredImages(p as never, project) }))
  });
}

// Exporta UM produto (com suas variacoes) para o Olist, OU finaliza o lote.
export async function POST(request: Request) {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });
  if (normalizeErp(project.erp) !== "olist") {
    return NextResponse.json({ ok: false, error: "Este projeto nao e um projeto Olist." }, { status: 409 });
  }

  const body = await request.json().catch(() => ({}));

  // Finaliza: registra a exportacao no historico do projeto.
  if (body?.finalize) {
    const applied = Number(body.applied) || 0;
    const stamp = new Date().toISOString().replace(/[:T]/g, "-").slice(0, 19);
    await prisma.exportRecord.create({
      data: { projectId: project.id, userId: user?.id ?? null, productCount: applied, fileName: `olist-api-${stamp}`, filePath: null }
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

  const missingImages = missingRequiredImages(parent, project);
  if (missingImages) {
    return NextResponse.json({
      ok: false,
      productId,
      name: parent.originalName,
      error: `Faltam fotos aprovadas: ${missingImages.join(", ")}.`
    });
  }

  const variations = parent.sku
    ? ((await prisma.productReview.findMany({
        where: { projectId: project.id, relationType: "variation", parentSku: parent.sku },
        include: INCLUDE,
        orderBy: { createdAt: "asc" }
      })) as ExportProduct[])
    : [];

  try {
    const { payload, marcaNome, variationImages = [] } = buildOlistProductPayload(parent, variations);
    if (!payload.sku) {
      return NextResponse.json({ ok: false, productId, name: parent.originalName, error: "Produto sem SKU/codigo." });
    }

    const persistedOlistId = Number(parent.olistProductId);
    const result = await upsertOlistProduct(
      payload,
      mode,
      project.id,
      Number.isFinite(persistedOlistId) && persistedOlistId > 0 ? persistedOlistId : undefined,
      marcaNome ?? undefined,
      variationImages
    );
    if (!result.ok) {
      let error = result.error || "Falha ao exportar.";
      // Erro de variacao: anexa o que foi ENVIADO em cada uma (grade/sku/gtin/preco)
      // pra flagrar na hora a variacao furada (grade vazia, gtin repetido, sem preco...).
      if (payload.variacoes?.length && /variac/i.test(error)) {
        const dbg = payload.variacoes
          .map((v, i) => {
            const grade = v.grade?.map((g) => `${g.chave}:${g.valor}`).join(";") || "SEM GRADE";
            return `#${i + 1} [${grade}] sku=${v.sku || "–"} gtin=${v.gtin || "–"} preco=${v.precos?.preco ?? "–"}`;
          })
          .join(" | ");
        error = `${error} || enviado: ${dbg}`.slice(0, 600);
      }
      // Persiste o payload enviado + a resposta crua do Tiny para diagnostico.
      await prisma.webhookLog
        .create({
          data: {
            productReviewId: productId,
            projectId: project.id,
            type: "olist_export_error",
            direction: "internal",
            status: "error",
            payload: toJsonString({ sent: payload, olistResponse: result.raw })
          }
        })
        .catch(() => {});
      return NextResponse.json({ ok: false, productId, name: parent.originalName, error, unconfirmed: result.unconfirmed });
    }

    // Estoque do pai: no CREATE ja foi inline; no UPDATE aplica via /estoque.
    let stockSet = false;
    if (result.olistId && result.action === "updated" && parent.stock != null) {
      stockSet = await setOlistStock(result.olistId, parent.stock, project.id);
    }

    // Marca o produto como exportado (status persistente no dashboard).
    await prisma.productReview
      .update({
        where: { id: productId },
        data: {
          olistExportedAt: new Date(),
          olistProductId: result.olistId ? String(result.olistId) : undefined,
          olistExportAction: result.action
        }
      })
      .catch(() => {});

    return NextResponse.json({
      ok: true,
      productId,
      name: parent.originalName,
      codigo: payload.sku,
      action: result.action,
      olistId: result.olistId,
      images: payload.anexos?.length ?? 0,
      variations: variations.length,
      stockSet,
      // Avisos nao-fatais do envio (gtin removido, variacao/anexo com falha):
      // aparecem na linha do produto com o icone de alerta.
      warning: result.error || undefined
    });
  } catch (error) {
    return NextResponse.json({ ok: false, productId, name: parent.originalName, error: error instanceof Error ? error.message : "Falha ao exportar." });
  }
}
