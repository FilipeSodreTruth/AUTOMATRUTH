import { NextResponse } from "next/server";
import { manualDescriptionSources, variationPromptIncludesManualDescriptions } from "@/lib/ai-copy";
import { buildBlingProductPayload, type ExportProduct } from "@/lib/bling-api-export";
import { getBlingConnectionStatus } from "@/lib/bling-client";
import { getBlingVariationIndex, normAttr, setBlingStock, upsertBlingProduct } from "@/lib/bling-products";
import { planBlingStock } from "@/lib/bling-stock-plan";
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
  webhookLogs: { where: { type: "curation_resolved" }, orderBy: { createdAt: "desc" as const }, take: 1 },
};

const EXPORTABLE_WHERE = {
  OR: [
    { status: "ai_generated" },
    { status: "ai_approved" },
    { status: "ready_to_export" },
    // Produtos PULADOS (sem info p/ titulo/descricao): exportaveis tambem, vao pro
    // Bling marcados com "REVISAR" no nome (ver buildBlingProductPayload).
    { status: "ignored_ml" },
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

// Exporta UM produto (com suas variacoes) para o Bling, OU finaliza o lote.
export async function POST(request: Request) {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });
  if (normalizeErp(project.erp) !== "bling") {
    return NextResponse.json({ ok: false, error: "Este projeto nao e um projeto Bling." }, { status: 409 });
  }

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

  const variationsNeedingCopy = variations.filter((child) => {
    const manualDescriptions = manualDescriptionSources(child);
    return manualDescriptions.length > 0 && !variationPromptIncludesManualDescriptions(
      child.aiGenerations[0]?.promptUsed,
      parent.originalName,
      manualDescriptions
    );
  });
  if (variationsNeedingCopy.length) {
    const labels = variationsNeedingCopy.map((child) => child.sku || child.originalName).join(", ");
    return NextResponse.json({
      ok: false,
      productId,
      name: parent.originalName,
      error: `Gere novamente a descrição combinada destas variações antes de exportar: ${labels}.`
    }, { status: 409 });
  }

  try {
    const payload = buildBlingProductPayload(parent, variations);
    if (!payload.codigo) {
      return NextResponse.json({ ok: false, productId, name: parent.originalName, error: "Produto sem SKU/codigo." });
    }

    const result = await upsertBlingProduct(payload, mode, project.id);
    if (!result.ok) {
      let error = result.error || "Falha ao exportar.";
      // Erro de variacao: anexa o que foi ENVIADO em cada uma (atributo/sku/gtin/preco)
      // pra flagrar na hora a variacao furada (atributo vazio, gtin repetido, sem preco...).
      if (payload.variacoes?.length && /variac/i.test(error)) {
        const dbg = payload.variacoes
          .map((v, i) => `#${i + 1} [${v.variacao?.nome || "SEM ATRIBUTO"}] sku=${v.codigo || "–"} gtin=${v.gtin || "–"} preco=${v.preco ?? "–"}`)
          .join(" | ");
        error = `${error} || enviado: ${dbg}`.slice(0, 600);
      }
      // Persiste o payload enviado + a resposta crua do Bling para diagnostico.
      await prisma.webhookLog
        .create({
          data: {
            productReviewId: productId,
            projectId: project.id,
            type: "bling_export_error",
            direction: "internal",
            status: "error",
            payload: toJsonString({ sent: payload, blingResponse: result.raw })
          }
        })
        .catch(() => {});
      return NextResponse.json({ ok: false, productId, name: parent.originalName, error, unconfirmed: result.unconfirmed });
    }

    // Estoque (best-effort, nao derruba a exportacao). Com variacoes o saldo vai em
    // CADA variacao — no Bling o pai "formato V" so soma. Antes so o pai recebia
    // saldo, entao produto com variacao chegava zerado.
    let stockSet = 0;
    const stockErrors: string[] = [];
    if (result.blingId && result.action !== "skipped") {
      const index = variations.length ? await getBlingVariationIndex(result.blingId, project.id) : null;
      const alvos = planBlingStock({
        parentBlingId: result.blingId,
        parentName: parent.originalName,
        parentStock: parent.stock,
        variations: variations.map((child, i) => ({
          name: child.originalName,
          sku: child.sku,
          stock: child.stock,
          blingId:
            (child.sku ? index?.byCodigo.get(String(child.sku)) : undefined) ??
            index?.byAttr.get(normAttr(payload.variacoes?.[i]?.variacao?.nome)) ??
            null
        }))
      });
      for (const alvo of alvos) {
        const r = await setBlingStock(alvo.blingId, alvo.quantidade, project.id);
        if (r.ok) stockSet += 1;
        else stockErrors.push(`${alvo.label}: ${r.error}`);
      }
      // Estoque na planilha mas nenhum alvo: variacao que nao casou com o Bling.
      if (!alvos.length && (parent.stock != null || variations.some((v) => v.stock != null))) {
        stockErrors.push("nao foi possivel identificar onde aplicar o saldo (variacao sem SKU casando no Bling?)");
      }
    }
    if (stockErrors.length) {
      await prisma.webhookLog
        .create({
          data: {
            productReviewId: productId,
            projectId: project.id,
            type: "bling_stock_error",
            direction: "internal",
            status: "error",
            payload: toJsonString({ blingId: result.blingId, erros: stockErrors })
          }
        })
        .catch(() => {});
    }

    // Marca o produto como exportado (status persistente no dashboard).
    await prisma.productReview
      .update({
        where: { id: productId },
        data: {
          blingExportedAt: new Date(),
          blingProductId: result.blingId ? String(result.blingId) : undefined,
          blingExportAction: result.action
        }
      })
      .catch(() => {});

    return NextResponse.json({
      ok: true,
      productId,
      name: parent.originalName,
      codigo: payload.codigo,
      action: result.action,
      blingId: result.blingId,
      images: payload.midia?.imagens.imagensURL.length ?? 0,
      variations: variations.length,
      stockSet,
      // O front mostra isso como aviso na linha do produto: exportou, mas o saldo
      // nao foi aplicado (antes isso passava em branco e o produto ficava zerado).
      stockWarning: stockErrors.length ? `estoque nao aplicado — ${stockErrors.join("; ")}`.slice(0, 300) : undefined
    });
  } catch (error) {
    return NextResponse.json({ ok: false, productId, name: parent.originalName, error: error instanceof Error ? error.message : "Falha ao exportar." });
  }
}
