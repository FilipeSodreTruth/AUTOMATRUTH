import { NextResponse } from "next/server";
import { gateProjectMutation } from "@/lib/client-gate";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { uploadImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";
import { normalizeImageUrl, rehostImageUrl } from "@/lib/image-rehost";
import { REFERENCE_SLOTS } from "@/lib/image-roles";
import { upsertReferenceSlot } from "@/lib/product-category-images";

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

// Define UMA das 2 fotos de referencia de estilo do produto (slots 5/6) - por
// UPLOAD de arquivo ou por LINK, as mesmas duas opcoes da foto de referencia padrao
// (POST /api/products/[id]/reference-photo). Além do modo "foto manual", aceita
// replaceReference para substituir somente este slot sem alterar a categoria
// ou interromper o outro slot. Grava a URL em
// manualReferencePhoto1Url/2Url e upserta o slot 5/6 correspondente (mesma
// primitiva que o fluxo de categoria usa).
//
// Ate 2026-08-26 o link tinha que ser uma das fotos do ANUNCIO ML vinculado.
// Nao fazia sentido pra este slot: a referencia de estilo e o anuncio de OUTRO
// produto, que o operador achou bonito - por definicao nao esta no anuncio deste.
// Agora aceita link livre, re-hospedado por rehostImageUrl (que passa pelo guard
// anti-SSRF do fetchImageBytes). Se o rehost nao conseguir validar a origem como
// imagem publica, a rota devolve 400 e NAO grava nada.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const product = access.product!;
  const gate = await gateProjectMutation(product.projectId);
  if (gate) return gate;

  const projectId = product.projectId || "sem-projeto";
  const contentType = request.headers.get("content-type") || "";
  let slot: number;
  let photoUrl: string;

  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      if (!product.manualReferenceMode && form.get("replaceReference") !== "true") {
        return NextResponse.json({ ok: false, error: "Produto nao esta no modo foto manual." }, { status: 400 });
      }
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
      if (!product.manualReferenceMode && body?.replaceReference !== true) {
        return NextResponse.json({ ok: false, error: "Produto nao esta no modo foto manual." }, { status: 400 });
      }
      slot = Number(body?.slot);
      if (slot !== 1 && slot !== 2) return NextResponse.json({ ok: false, error: "Slot invalido (use 1 ou 2)." }, { status: 400 });
      // `url` e o campo novo; `sourceUrl` fica aceito porque era o nome antigo -
      // um robo/aba aberta com o payload velho continua funcionando.
      const url = normalizeImageUrl(String(body?.url || body?.sourceUrl || ""));
      if (!/^https?:\/\//i.test(url)) return NextResponse.json({ ok: false, error: "Informe um link de imagem valido (http/https)." }, { status: 400 });
      const rehosted = await rehostImageUrl(url, `${projectId}/${id}/manual-reference-${slot}-${Date.now()}.jpg`);
      if (!rehosted) {
        return NextResponse.json(
          { ok: false, error: "Nao consegui baixar esse endereco como imagem publica. Use o link direto da foto ou envie o arquivo." },
          { status: 400 }
        );
      }
      photoUrl = rehosted;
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
