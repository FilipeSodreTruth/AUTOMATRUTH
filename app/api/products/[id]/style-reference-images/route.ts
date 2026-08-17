import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { uploadImage, deleteImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";
import { REFERENCE_SLOTS } from "@/lib/image-roles";
import { gateProjectMutation } from "@/lib/client-gate";

async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    select: { id: true, projectId: true },
  });
  if (!product) return { error: NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 }) };
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return { error: NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 }) };
    }
  }
  return { product };
}

const EXT_BY_TYPE: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

// Sobe uma imagem de referencia de ESTILO (de outro produto/anuncio, qualquer
// nicho) e cria o slot extra (5 ou 6 - a primeira posicao livre). So a
// composicao dela e usada pela IA depois (worker pago) - nunca a marca/logo.
// Ao criar a linha ja em "generating", o worker pega na proxima rodada, sem
// precisar de revisao de prompt no meio (fluxo direto).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  // Conta cliente fora de "ativa" nao pode gerar imagem nova (mesmo gate das
  // outras rotas de mutacao de imagem: images/extra-images/own-images).
  const gate = await gateProjectMutation(access.product!.projectId);
  if (gate) return gate;
  const projectId = access.product!.projectId || "sem-projeto";

  const existing = await prisma.productImage.findMany({
    where: { productReviewId: id, slot: { in: [...REFERENCE_SLOTS] } },
    select: { slot: true, status: true },
  });
  // "error" (falha na extracao de estilo) libera o slot igual "rejected": o
  // upsert abaixo reaproveita a linha e o worker tenta de novo na proxima rodada.
  const occupied = new Set(
    existing.filter((i) => i.status !== "rejected" && i.status !== "error").map((i) => i.slot)
  );
  const slot = REFERENCE_SLOTS.find((s) => !occupied.has(s));
  if (!slot) {
    return NextResponse.json(
      { ok: false, error: "Ja tem as 2 imagens extras por referencia. Remova uma antes de subir outra." },
      { status: 400 }
    );
  }

  try {
    const contentType = request.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json({ ok: false, error: "Envie a imagem como arquivo." }, { status: 400 });
    }
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: "Envie um arquivo de imagem." }, { status: 400 });
    }

    const raw = new Uint8Array(await file.arrayBuffer());
    const img = await normalizeForUpload(raw, file.type || "image/png", EXT_BY_TYPE[file.type] || "png");
    const path = `${projectId}/${id}/styleref/${slot}-${Date.now()}.${img.ext}`;
    const up = await uploadImage(path, img.bytes, img.contentType);

    await prisma.productImage.upsert({
      where: { productReviewId_slot: { productReviewId: id, slot } },
      create: {
        productReviewId: id,
        slot,
        label: slot === "5-referencia-1" ? "Referência 1" : "Referência 2",
        status: "generating",
        styleReferenceUrl: up.publicUrl,
        rejectionReason: null,
        error: null,
      },
      update: {
        status: "generating",
        styleReferenceUrl: up.publicUrl,
        rejectionReason: null,
        error: null,
      },
    });
    return NextResponse.json({ ok: true, slot });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Falha ao salvar a referencia.";
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}

// Remove a imagem extra (linha do slot inteira) - libera a posicao pra subir
// outra referencia. So apaga do Storage o RESULTADO gerado (storagePath); a
// imagem de referencia original fica orfa no bucket (custo de storage
// desprezivel, nao vale a complexidade de re-parsear o path a partir da URL).
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const gate = await gateProjectMutation(access.product!.projectId);
  if (gate) return gate;
  const body = await request.json().catch(() => ({}));
  const slot = String(body?.slot || "");
  if (!(REFERENCE_SLOTS as readonly string[]).includes(slot)) {
    return NextResponse.json({ ok: false, error: "Slot invalido." }, { status: 400 });
  }
  const existing = await prisma.productImage.findUnique({
    where: { productReviewId_slot: { productReviewId: id, slot } },
    select: { storagePath: true },
  });
  if (existing?.storagePath) await deleteImage(existing.storagePath);
  await prisma.productImage.deleteMany({ where: { productReviewId: id, slot } });
  return NextResponse.json({ ok: true });
}
