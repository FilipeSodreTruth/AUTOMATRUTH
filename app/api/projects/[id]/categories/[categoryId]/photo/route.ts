import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { uploadImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";
import { fetchImageBytes, normalizeImageUrl } from "@/lib/image-rehost";
import { REFERENCE_SLOTS } from "@/lib/image-roles";

const EXT_BY_TYPE: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

// Sobe (ou troca) a foto de referencia de UM dos 2 slots da categoria, e regenera
// os slots 5/6 de TODOS os produtos que usam essa categoria (mesmo upsert que
// /api/products/[id]/category faz por produto, aplicado em lote).
export async function POST(request: Request, context: { params: Promise<{ id: string; categoryId: string }> }) {
  const { id, categoryId } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Sem permissao." }, { status: 403 });
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) {
    return NextResponse.json({ ok: false, error: "Projeto nao encontrado." }, { status: 404 });
  }
  const category = await prisma.productCategory.findUnique({ where: { id: categoryId } });
  if (!category || category.projectId !== id) {
    return NextResponse.json({ ok: false, error: "Categoria nao encontrada." }, { status: 404 });
  }
  const gate = await gateProjectMutation(id);
  if (gate) return gate;

  const contentType = request.headers.get("content-type") || "";
  let raw: Uint8Array;
  let mimeType: string;
  let ext: string;
  let slot: number;

  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    slot = Number(form.get("slot"));
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Envie um arquivo de imagem." }, { status: 400 });
    raw = new Uint8Array(await file.arrayBuffer());
    mimeType = file.type || "image/png";
    ext = EXT_BY_TYPE[file.type] || "png";
  } else {
    const body = await request.json().catch(() => ({}));
    slot = Number(body?.slot);
    const url = normalizeImageUrl(String(body?.url || ""));
    if (!/^https?:\/\//i.test(url)) return NextResponse.json({ ok: false, error: "Informe um link de imagem valido." }, { status: 400 });
    const fetched = await fetchImageBytes(url);
    if (!fetched) return NextResponse.json({ ok: false, error: "Nao foi possivel baixar essa imagem." }, { status: 400 });
    raw = fetched.bytes;
    mimeType = fetched.contentType;
    ext = fetched.ext;
  }

  if (slot !== 1 && slot !== 2) return NextResponse.json({ ok: false, error: "Slot invalido (use 1 ou 2)." }, { status: 400 });

  const img = await normalizeForUpload(raw, mimeType, ext);
  const path = `${id}/categories/${categoryId}/${slot}-${Date.now()}.${img.ext}`;
  const up = await uploadImage(path, img.bytes, img.contentType);

  const field = slot === 1 ? "referencePhoto1Url" : "referencePhoto2Url";
  const updated = await prisma.productCategory.update({ where: { id: categoryId }, data: { [field]: up.publicUrl } });

  const photo1 = slot === 1 ? up.publicUrl : category.referencePhoto1Url;
  const photo2 = slot === 2 ? up.publicUrl : category.referencePhoto2Url;
  if (category.needsExtraPhotos && photo1 && photo2) {
    const products = await prisma.productReview.findMany({ where: { categoryId }, select: { id: true } });
    const refs: [string, string] = [photo1, photo2];
    for (const product of products) {
      for (let i = 0; i < REFERENCE_SLOTS.length; i++) {
        const refSlot = REFERENCE_SLOTS[i];
        await prisma.productImage.upsert({
          where: { productReviewId_slot: { productReviewId: product.id, slot: refSlot } },
          create: { productReviewId: product.id, slot: refSlot, label: i === 0 ? "Referência 1" : "Referência 2", status: "generating", styleReferenceUrl: refs[i], rejectionReason: null, error: null },
          update: { status: "generating", styleReferenceUrl: refs[i], rejectionReason: null, error: null }
        });
      }
    }
  }

  return NextResponse.json({ ok: true, category: updated });
}
