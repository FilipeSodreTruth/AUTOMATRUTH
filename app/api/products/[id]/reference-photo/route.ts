import { NextResponse } from "next/server";
import { canAccessProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { uploadImage } from "@/lib/supabase-storage";

async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  const product = await prisma.productReview.findUnique({ where: { id: productId }, select: { id: true, projectId: true } });
  if (!product) return { error: NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 }) };
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { ownerId: true } });
    if (project && !canAccessProject(user, project)) {
      return { error: NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 }) };
    }
  }
  return { product };
}

const EXT_BY_TYPE: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp" };

// Link do Google Drive ("file/d/ID/view", "open?id=ID", "uc?id=ID") nao e imagem
// direta -> converte pro download direto, que da pra baixar/exibir.
function normalizeImageUrl(raw: string): string {
  const url = raw.trim();
  const drive = url.match(/drive\.google\.com\/(?:file\/d\/|uc\?(?:[^]*?&)?id=|open\?(?:[^]*?&)?id=)([a-zA-Z0-9_-]{10,})/);
  if (drive) return `https://drive.google.com/uc?export=download&id=${drive[1]}`;
  return url;
}

// Baixa a imagem do link e re-hospeda no Supabase (mais confiavel: a IA e o robo
// leem uma URL publica nossa, e resolve o Drive). Se falhar (link privado, nao-
// imagem), guarda o proprio link normalizado como fallback.
async function rehostImageUrl(url: string, projectId: string, productId: string): Promise<string> {
  try {
    const res = await fetch(url, {
      headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36" },
      redirect: "follow"
    });
    const contentType = (res.headers.get("content-type") || "").split(";")[0].trim();
    if (res.ok && contentType.startsWith("image/")) {
      const bytes = new Uint8Array(await res.arrayBuffer());
      if (bytes.byteLength > 0 && bytes.byteLength < 15_000_000) {
        const ext = EXT_BY_TYPE[contentType] || "png";
        const up = await uploadImage(`${projectId}/${productId}/reference.${ext}`, bytes, contentType || "image/png");
        return `${up.publicUrl}?t=${Date.now()}`;
      }
    }
  } catch {
    // ignora: cai no fallback do link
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
      const ext = EXT_BY_TYPE[file.type] || "png";
      const bytes = new Uint8Array(await file.arrayBuffer());
      const path = `${projectId}/${id}/reference.${ext}`;
      const up = await uploadImage(path, bytes, file.type || "image/png");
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
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Falha ao salvar a foto." }, { status: 500 });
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
