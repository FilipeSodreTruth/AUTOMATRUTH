import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { uploadImage } from "@/lib/supabase-storage";
import { normalizeExtraPhoto, normalizeMarketplaceSquare } from "@/lib/image-normalize";
import { fetchImageBytes, normalizeImageUrl } from "@/lib/image-rehost";
import { gateProjectMutation } from "@/lib/client-gate";
import { maybeConsumeCredit } from "@/lib/client-consume";

// Fotos PROPRIAS EXTRAS na galeria da IA: a IA gera as 4, e o usuario pode somar
// fotos suas (slots "extra-N", status "approved"). Como o export (approvedImageLinks)
// pega QUALQUER ProductImage aprovado, essas entram no Bling junto das 4 da IA.
// Diferente de "Ja tenho minhas fotos" (ownImages), que PULA a IA.

async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  const product = await prisma.productReview.findUnique({ where: { id: productId }, select: { id: true, projectId: true } });
  if (!product) return { error: NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 }) };
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return { error: NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 }) };
    }
  }
  return { product, user };
}

const EXT_BY_TYPE: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

async function nextSlotIndex(productReviewId: string) {
  const rows = await prisma.productImage.findMany({ where: { productReviewId }, select: { slot: true } });
  const used = rows
    .map((r) => r.slot)
    .filter((s) => s.startsWith("extra-"))
    .map((s) => Number(s.slice("extra-".length)))
    .filter((n) => Number.isFinite(n));
  return (used.length ? Math.max(...used) : 0) + 1;
}

// POST: adiciona 1+ fotos proprias (multipart "files"/"file") OU JSON { url }.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  // Fotos extras nascem "approved" e contam para o total de 4 que FINALIZA o
  // produto: conta cliente fora de "ativa" nao pode adicionar.
  const gate = await gateProjectMutation(access.product!.projectId);
  if (gate) return gate;
  const projectId = access.product!.projectId || "sem-projeto";

  try {
    let index = await nextSlotIndex(id);
    const created: Array<{ slot: string; publicUrl: string }> = [];
    const contentType = request.headers.get("content-type") || "";

    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const files = [...form.getAll("files"), form.get("file")].filter((f): f is File => f instanceof File);
      if (!files.length) return NextResponse.json({ ok: false, error: "Envie pelo menos uma imagem." }, { status: 400 });
      // Foto vinda do "Usar no cadastro" (anuncio do ML) entra em quadro branco de
      // 1200x1200, mesma dimensao das 4 artes da IA - anuncio traz cada foto numa
      // proporcao. Foto que o operador sobe do PC dele NAO passa por isso.
      const doAnuncio = String(form.get("origem") || "") === "anuncio";
      for (const file of files) {
        const raw = new Uint8Array(await file.arrayBuffer());
        // Foto extra: sempre PNG, nunca webp (Shopee rejeita webp na exportacao).
        const quadrada = doAnuncio ? await normalizeMarketplaceSquare(raw) : null;
        const img = quadrada ?? (await normalizeExtraPhoto(raw)) ?? { bytes: raw, contentType: file.type || "image/png", ext: EXT_BY_TYPE[file.type] || "png" };
        const ext = img.ext;
        const bytes = img.bytes;
        const slot = `extra-${index}`;
        const path = `${projectId}/${id}/extra/${slot}-${Date.now()}.${ext}`;
        const up = await uploadImage(path, bytes, img.contentType);
        await prisma.productImage.create({
          data: { productReviewId: id, slot, label: "Foto propria", status: "approved", storagePath: path, publicUrl: up.publicUrl }
        });
        created.push({ slot, publicUrl: up.publicUrl });
        index += 1;
      }
    } else {
      const body = await request.json().catch(() => ({}));
      const url = normalizeImageUrl(String(body?.url || "").trim());
      if (!/^https?:\/\//i.test(url)) return NextResponse.json({ ok: false, error: "Informe um link de imagem valido." }, { status: 400 });
      // Baixa e re-hospeda no nosso Storage - NUNCA guarda o link cru aqui: um link
      // temporario (ex: URL assinada do proprio Bling, expira em horas) ja causou
      // export perder a foto do produto silenciosamente (Bling nao conseguiu buscar
      // o link vencido, e o passo de "limpar antes" ja tinha rodado - ver upsertBlingProduct).
      const fetched = await fetchImageBytes(url);
      if (!fetched) {
        return NextResponse.json({ ok: false, error: "Nao consegui baixar essa imagem (link privado, expirado ou fora do ar). Baixe a foto e suba o arquivo em vez do link." }, { status: 400 });
      }
      const img = (await normalizeExtraPhoto(fetched.bytes)) ?? { bytes: fetched.bytes, contentType: fetched.contentType, ext: fetched.ext };
      const slot = `extra-${index}`;
      const path = `${projectId}/${id}/extra/${slot}-${Date.now()}.${img.ext}`;
      const up = await uploadImage(path, img.bytes, img.contentType);
      await prisma.productImage.create({
        data: { productReviewId: id, slot, label: "Foto propria", status: "approved", storagePath: path, publicUrl: up.publicUrl }
      });
      created.push({ slot, publicUrl: up.publicUrl });
    }

    // Conta cliente: se estas fotos FINALIZARAM o produto, debita 1 cadastro (idempotente).
    await maybeConsumeCredit(id, access.user?.email ?? null);
    return NextResponse.json({ ok: true, created });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    // "Failed to parse body as FormData" = envio chegou truncado (conexao caiu
    // ou arquivo muito grande p/ o proxy). Mensagem em ingles crua confundia.
    const humano = /FormData|body/i.test(msg)
      ? "Falha ao receber as fotos (envio interrompido ou arquivo grande demais). Tente de novo com uma foto por vez ou arquivos menores."
      : msg || "Falha ao salvar as fotos.";
    return NextResponse.json({ ok: false, error: humano }, { status: 500 });
  }
}

// DELETE: remove uma foto extra (JSON { slot }). So apaga slots "extra-*".
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const body = await request.json().catch(() => ({}));
  const slot = String(body?.slot || "");
  if (!slot.startsWith("extra-")) return NextResponse.json({ ok: false, error: "So fotos proprias podem ser removidas aqui." }, { status: 400 });
  await prisma.productImage.deleteMany({ where: { productReviewId: id, slot } });
  return NextResponse.json({ ok: true });
}
