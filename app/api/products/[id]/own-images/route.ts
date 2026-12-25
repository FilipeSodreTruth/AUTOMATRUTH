import { ImageUploadError, readImageUpload } from "@/lib/image-upload-server";
import { NextResponse } from "next/server";
import { fromJsonString, toJsonString } from "@/lib/json";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";
import { uploadImage } from "@/lib/supabase-storage";
import { normalizeUploadedImage } from "@/lib/image-normalize";
import { fetchImageBytes, normalizeImageUrl } from "@/lib/image-rehost";
import { gateProjectMutation } from "@/lib/client-gate";
import { maybeConsumeCredit } from "@/lib/client-consume";

async function ensureAccess(productId: string) {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ ok: false, error: "Nao autenticado." }, { status: 401 }) };
  const product = await prisma.productReview.findUnique({ where: { id: productId }, select: { id: true, projectId: true, ownImages: true } });
  if (!product) return { error: NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 }) };
  if (product.projectId) {
    const project = await prisma.project.findUnique({ where: { id: product.projectId }, select: { id: true, ownerId: true } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return { error: NextResponse.json({ ok: false, error: "Sem acesso a este produto." }, { status: 403 }) };
    }
  }
  return { product, user };
}

function current(product: { ownImages: string | null }) {
  return fromJsonString<string[]>(product.ownImages, []).filter((u) => typeof u === "string" && u.trim());
}

// Adiciona fotos proprias: upload de 1+ arquivos OU JSON { url }.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  // 4+ fotos proprias FINALIZAM o produto (mesma regra do relatorio): conta
  // cliente fora de "ativa" nao pode subir foto propria.
  const gate = await gateProjectMutation(access.product!.projectId);
  if (gate) return gate;
  const projectId = access.product!.projectId || "sem-projeto";
  const images = current(access.product!);

  try {
    const contentType = request.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const files = await readImageUpload(request);
      let i = images.length;
      for (const file of files) {
        const raw = new Uint8Array(await file.arrayBuffer());
        // Foto de usuario e normalizada (JPEG canonico): celular gera MPO/HDR que a OpenAI recusa.
        const img = await normalizeUploadedImage(raw);
        if (!img) {
          return NextResponse.json({ ok: false, error: "Não foi possível converter a foto para JPEG." }, { status: 422 });
        }
        const ext = img.ext;
        const bytes = img.bytes;
        const path = `${projectId}/${id}/own/${Date.now()}-${i++}.${ext}`;
        const up = await uploadImage(path, bytes, img.contentType);
        images.push(up.publicUrl);
      }
    } else {
      const body = await request.json().catch(() => ({}));
      const url = normalizeImageUrl(String(body?.url || ""));
      if (!/^https?:\/\//i.test(url)) return NextResponse.json({ ok: false, error: "Informe um link de imagem valido." }, { status: 400 });
      // Baixa e re-hospeda no Supabase (resolve Drive). Se nao baixar, recusa:
      // guardar o link cru enchia o banco de pagina de anuncio/URL assinada
      // expirada, que depois estourava 403/timeout no otimizador do Next.
      const fetched = await fetchImageBytes(url);
      if (!fetched) {
        return NextResponse.json(
          { ok: false, error: "Nao consegui baixar esse endereco como imagem publica. Use o link direto da foto ou envie o arquivo." },
          { status: 400 }
        );
      }
      const img = await normalizeUploadedImage(fetched.bytes);
      if (!img) {
        return NextResponse.json({ ok: false, error: "Não foi possível converter a foto para JPEG." }, { status: 422 });
      }
      const path = `${projectId}/${id}/own/${Date.now()}.${img.ext}`;
      const up = await uploadImage(path, img.bytes, img.contentType);
      images.push(up.publicUrl);
    }

    // Subir fotos proprias garante o modo "minhas fotos" ligado (robo pula).
    await prisma.productReview.update({ where: { id }, data: { ownImages: toJsonString(images), useOwnImages: true } });
    // Conta cliente: se estas fotos FINALIZARAM o produto, debita 1 cadastro (idempotente).
    await maybeConsumeCredit(id, access.user?.email ?? null);
    return NextResponse.json({ ok: true, images });
  } catch (error) {
    if (error instanceof ImageUploadError) return NextResponse.json({ ok: false, error: error.message }, { status: error.status });
    const msg = error instanceof Error ? error.message : "";
    // "Failed to parse body as FormData" = envio chegou truncado (conexao caiu
    // ou arquivo muito grande p/ o proxy). Mensagem em ingles crua confundia.
    const humano = /FormData|body/i.test(msg)
      ? "Falha ao receber as fotos (envio interrompido ou arquivo grande demais). Tente de novo com uma foto por vez ou arquivos menores."
      : msg || "Falha ao salvar as fotos.";
    return NextResponse.json({ ok: false, error: humano }, { status: 500 });
  }
}

// Remove uma foto propria (JSON { url }).
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const body = await request.json().catch(() => ({}));
  const url = String(body?.url || "").trim();
  const images = current(access.product!).filter((u) => u !== url);
  await prisma.productReview.update({ where: { id }, data: { ownImages: images.length ? toJsonString(images) : null } });
  return NextResponse.json({ ok: true, images });
}

// PUT { images }: reordena as fotos proprias. A ordem aqui e a ordem que vai pro
// Bling (1a = capa). So aceita reordenar as que ja existem (nao adiciona URLs novas).
export async function PUT(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const access = await ensureAccess(id);
  if (access.error) return access.error;
  const existing = current(access.product!);
  const set = new Set(existing);
  const body = await request.json().catch(() => ({}));
  const requested: string[] = Array.isArray(body?.images) ? body.images.map((x: unknown) => String(x)) : [];
  const ordered = requested.filter((u) => set.has(u));
  for (const u of existing) if (!ordered.includes(u)) ordered.push(u); // nunca perde uma foto
  await prisma.productReview.update({ where: { id }, data: { ownImages: ordered.length ? toJsonString(ordered) : null } });
  return NextResponse.json({ ok: true, images: ordered });
}
