import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { uploadImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";
import { fetchImageBytes, normalizeImageUrl } from "@/lib/image-rehost";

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
  return { product };
}

const EXT_BY_TYPE: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

// Baixa a imagem do link (via fetchImageBytes, que ja barra SSRF) e re-hospeda no
// Supabase (mais confiavel: a IA e o robo leem uma URL publica nossa, e resolve o
// Drive). Se falhar (link privado, nao-imagem, destino bloqueado), guarda o proprio
// link normalizado como fallback.
async function rehostImageUrl(url: string, projectId: string, productId: string): Promise<string> {
  const fetched = await fetchImageBytes(url);
  if (fetched) {
    const up = await (async () => { const img = await normalizeForUpload(fetched.bytes, fetched.contentType, fetched.ext); return uploadImage(`${projectId}/${productId}/reference.${fetched.ext}`.replace(/\.[a-z0-9]+$/i, "." + img.ext), img.bytes, img.contentType); })();
    return `${up.publicUrl}?t=${Date.now()}`;
  }
  return url;
}

// Define a FOTO DE REFERENCIA MANUAL do produto (para gerar imagens sem anuncio ML).
// Aceita JSON { url } (link de foto) OU multipart com campo "file" (upload).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const projectId = access.product!.projectId || "sem-projeto";

  const contentType = request.headers.get("content-type") || "";
  try {
    let photoUrl = "";
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const file = form.get("file");
      if (!(file instanceof File)) return NextResponse.json({ ok: false, error: "Envie um arquivo de imagem." }, { status: 400 });
      const raw = new Uint8Array(await file.arrayBuffer());
      // Foto de usuario e normalizada (JPEG canonico): celular gera MPO/HDR que a OpenAI recusa.
      const img = await normalizeForUpload(raw, file.type || "image/png", EXT_BY_TYPE[file.type] || "png");
      const ext = img.ext;
      const bytes = img.bytes;
      const path = `${projectId}/${id}/reference.${ext}`;
      const up = await uploadImage(path, bytes, img.contentType);
      photoUrl = `${up.publicUrl}?t=${Date.now()}`; // cache-bust em re-upload
    } else {
      const body = await request.json().catch(() => ({}));
      const url = normalizeImageUrl(String(body?.url || ""));
      if (!/^https?:\/\//i.test(url)) return NextResponse.json({ ok: false, error: "Informe um link de imagem valido (http/https)." }, { status: 400 });
      photoUrl = await rehostImageUrl(url, projectId, id);
    }

    await prisma.productReview.update({ where: { id }, data: { manualPhotoUrl: photoUrl } });
    return NextResponse.json({ ok: true, manualPhotoUrl: photoUrl });
  } catch (error) {
    const msg = error instanceof Error ? error.message : "";
    const humano = /FormData|body/i.test(msg)
      ? "Falha ao receber a foto (envio interrompido ou arquivo grande demais). Tente de novo com um arquivo menor."
      : msg || "Falha ao salvar a foto.";
    return NextResponse.json({ ok: false, error: humano }, { status: 500 });
  }
}

// Remove a foto de referencia manual.
export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  await prisma.productReview.update({ where: { id }, data: { manualPhotoUrl: null } });
  return NextResponse.json({ ok: true });
}
