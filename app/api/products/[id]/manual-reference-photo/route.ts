import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { uploadImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";
import { fetchImageBytes, normalizeImageUrl } from "@/lib/image-rehost";
import { REFERENCE_SLOTS } from "@/lib/image-roles";
import { upsertReferenceSlot } from "@/lib/product-category-images";
import { candidateImageUrls, toHttps } from "@/lib/candidate-media";

const EXT_BY_TYPE: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  if (isCliente(user)) return { error: NextResponse.json({ ok: false, error: "Sem permissao." }, { status: 403 }) };
  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    select: { id: true, projectId: true, manualReferenceMode: true }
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

// Sobe (upload) ou escolhe (sourceUrl - uma das fotos do anuncio ML vinculado) UMA
// das 2 fotos de referencia manuais do produto - so funciona com o produto no modo
// "foto manual" (ver PATCH manual-reference-mode). Grava a URL em
// manualReferencePhoto1Url/2Url e upserta o slot 5/6 correspondente (mesma
// primitiva que o fluxo de categoria usa).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const product = access.product!;
  if (!product.manualReferenceMode) {
    return NextResponse.json({ ok: false, error: "Produto nao esta no modo foto manual." }, { status: 400 });
  }
  const gate = await gateProjectMutation(product.projectId);
  if (gate) return gate;

  const projectId = product.projectId || "sem-projeto";
  const contentType = request.headers.get("content-type") || "";
  let slot: number;
  let photoUrl: string;

  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      slot = Number(form.get("slot"));
      if (slot !== 1 && slot !== 2) return NextResponse.json({ ok: false, error: "Slot invalido (use 1 ou 2)." }, { status: 400 });
      const file = form.get("file");
      if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Envie um arquivo de imagem." }, { status: 400 });
      const raw = new Uint8Array(await file.arrayBuffer());
      const img = await normalizeForUpload(raw, file.type || "image/png", EXT_BY_TYPE[file.type] || "png");
      const path = `${projectId}/${id}/manual-reference-${slot}-${Date.now()}.${img.ext}`;
      const up = await uploadImage(path, img.bytes, img.contentType);
      photoUrl = up.publicUrl;
    } else {
      const body = await request.json().catch(() => ({}));
      slot = Number(body?.slot);
      if (slot !== 1 && slot !== 2) return NextResponse.json({ ok: false, error: "Slot invalido (use 1 ou 2)." }, { status: 400 });
      const url = normalizeImageUrl(String(body?.sourceUrl || ""));
      if (!/^https?:\/\//i.test(url)) return NextResponse.json({ ok: false, error: "Informe uma foto valida." }, { status: 400 });

      // So aceita uma foto que realmente pertence ao anuncio ML vinculado ao
      // produto - nao qualquer URL http(s) que o cliente mande (mesma logica do
      // linkedCandidate usada em app/products/[id]/page.tsx).
      const linked = await prisma.productReview.findUnique({
        where: { id },
        select: {
          decisions: { orderBy: { createdAt: "desc" }, take: 1, select: { candidateId: true } },
          candidates: { select: { id: true, imageUrl: true, pictures: true } }
        }
      });
      const latestDecision = linked?.decisions[0];
      const linkedCandidate = latestDecision?.candidateId
        ? linked?.candidates.find((c) => c.id === latestDecision.candidateId) ?? null
        : null;
      if (!candidateImageUrls(linkedCandidate).includes(toHttps(url))) {
        return NextResponse.json({ ok: false, error: "Essa foto nao pertence ao anuncio vinculado a este produto." }, { status: 400 });
      }

      const fetched = await fetchImageBytes(url);
      if (!fetched) return NextResponse.json({ ok: false, error: "Nao foi possivel baixar essa imagem." }, { status: 400 });
      const img = await normalizeForUpload(fetched.bytes, fetched.contentType, fetched.ext);
      const path = `${projectId}/${id}/manual-reference-${slot}-${Date.now()}.${img.ext}`;
      const up = await uploadImage(path, img.bytes, img.contentType);
      photoUrl = up.publicUrl;
    }

    const field = slot === 1 ? "manualReferencePhoto1Url" : "manualReferencePhoto2Url";
    await prisma.productReview.update({ where: { id }, data: { [field]: photoUrl } });
    await upsertReferenceSlot(id, REFERENCE_SLOTS[slot - 1], photoUrl);

    return NextResponse.json({ ok: true, [field]: photoUrl });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    const humano = /FormData|body/i.test(msg)
      ? "Falha ao receber a foto (envio interrompido ou arquivo grande demais). Tente de novo com um arquivo menor."
      : msg || "Falha ao salvar a foto.";
    return NextResponse.json({ ok: false, error: humano }, { status: 500 });
  }
}
