import { NextResponse } from "next/server";
import { fromJsonString, toJsonString } from "@/lib/json";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { uploadImage } from "@/lib/supabase-storage";
import { normalizeForUpload } from "@/lib/image-normalize";
import { fetchImageBytes, normalizeImageUrl } from "@/lib/image-rehost";

async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    select: { id: true, projectId: true, aiReferenceImages: true }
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

function current(product: { aiReferenceImages: string | null }) {
  return fromJsonString<string[]>(product.aiReferenceImages, []).filter((u) => typeof u === "string" && u.trim());
}

// Fotos PROPRIAS de referencia para a IA gerar (nao do anuncio). Invalida o brief
// do diretor (mudou a referencia). Subir foto OU body { url } adiciona e liga a
// fonte "own"; body { source } so alterna a fonte (own | announcement).
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const projectId = access.product!.projectId || "sem-projeto";
  const images = current(access.product!);

  try {
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const files = [...form.getAll("files"), form.get("file")].filter((f): f is File => f instanceof File);
      if (!files.length) return NextResponse.json({ ok: false, error: "Envie pelo menos uma imagem." }, { status: 400 });
      let i = images.length;
      for (const file of files) {
        const raw = new Uint8Array(await file.arrayBuffer());
        // Foto de usuario e normalizada (JPEG canonico): celular gera MPO/HDR que a OpenAI recusa.
        const img = await normalizeForUpload(raw, file.type || "image/png", EXT_BY_TYPE[file.type] || "png");
        const ext = img.ext;
        const bytes = img.bytes;
        const path = `${projectId}/${id}/airef/${Date.now()}-${i++}.${ext}`;
        const up = await uploadImage(path, bytes, img.contentType);
        images.push(up.publicUrl);
      }
    } else {
      const body = await request.json().catch(() => ({}));
      // So alternar a fonte (sem subir nada).
      if (body?.source && !body?.url) {
        const source = body.source === "own" ? "own" : null;
        await prisma.productReview.update({ where: { id }, data: { aiReferenceSource: source, imageArtDirection: null, imageArtDirectionAt: null } });
        return NextResponse.json({ ok: true, images, source });
      }
      const url = normalizeImageUrl(String(body?.url || ""));
      if (!/^https?:\/\//i.test(url)) return NextResponse.json({ ok: false, error: "Informe um link de imagem valido." }, { status: 400 });
      // Baixa e re-hospeda no Supabase (resolve Drive). Se nao baixar, recusa -
      // mesma regra da rota de fotos proprias (ver comentario la).
      const fetched = await fetchImageBytes(url);
      if (!fetched) {
        return NextResponse.json(
          { ok: false, error: "Nao consegui baixar esse endereco como imagem publica. Use o link direto da foto ou envie o arquivo." },
          { status: 400 }
        );
      }
      const img = await normalizeForUpload(fetched.bytes, fetched.contentType, fetched.ext);
      const path = `${projectId}/${id}/airef/${Date.now()}.${fetched.ext}`.replace(/\.[a-z0-9]+$/i, "." + img.ext);
      const up = await uploadImage(path, img.bytes, img.contentType);
      images.push(up.publicUrl);
    }

    // Subir referencia propria liga a fonte "own" e invalida o brief do diretor.
    await prisma.productReview.update({
      where: { id },
      data: { aiReferenceImages: toJsonString(images), aiReferenceSource: "own", imageArtDirection: null, imageArtDirectionAt: null }
    });
    return NextResponse.json({ ok: true, images, source: "own" });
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

// Remove uma foto de referencia propria (JSON { url }).
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const body = await request.json().catch(() => ({}));
  const url = String(body?.url || "").trim();
  const images = current(access.product!).filter((u) => u !== url);
  await prisma.productReview.update({
    where: { id },
    data: { aiReferenceImages: images.length ? toJsonString(images) : null, imageArtDirection: null, imageArtDirectionAt: null }
  });
  return NextResponse.json({ ok: true, images });
}

// PUT { images }: reordena as fotos de referencia. So reordena as existentes;
// invalida o brief do diretor (a 1a foto pode mudar).
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const existing = current(access.product!);
  const set = new Set(existing);
  const body = await request.json().catch(() => ({}));
  const requested: string[] = Array.isArray(body?.images) ? body.images.map((x: unknown) => String(x)) : [];
  const ordered = requested.filter((u) => set.has(u));
  for (const u of existing) if (!ordered.includes(u)) ordered.push(u);
  await prisma.productReview.update({
    where: { id },
    data: { aiReferenceImages: ordered.length ? toJsonString(ordered) : null, imageArtDirection: null, imageArtDirectionAt: null }
  });
  return NextResponse.json({ ok: true, images: ordered });
}
