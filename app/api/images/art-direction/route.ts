import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-token";
import { resolveAiReferenceUrls, orderReferencesForSlot } from "@/lib/candidate-media";
import { ArtDirection, generateArtDirection } from "@/lib/image-art-direction";
import { fromJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { pinProjectPhotoAccent } from "@/lib/card-accent-fixo";

export const dynamic = "force-dynamic";

// Os 4 slots, na mesma ordem do robo (scripts/codex-image-lib.mjs: IMAGE_SET).
const SLOTS = ["1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada"];

// Referencias JA ordenadas/filtradas por slot, resolvidas no servidor. O robo roda
// no PC do operador em .mjs puro e nao consegue importar lib/candidate-media.ts -
// devolver pronto aqui evita duplicar a regra de card/ordem nos dois lados (o worker
// pago chama orderReferencesForSlot direto).
function refsPorSlot(photoUrls: string[], artDirection: ArtDirection) {
  return Object.fromEntries(SLOTS.map((slot) => [slot, orderReferencesForSlot(photoUrls, artDirection, slot)]));
}

function stripHtml(html: string | null | undefined) {
  return String(html || "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// Devolve (e cacheia) o BRIEF VISUAL do produto: a identidade unica das 4 imagens
// (cor de destaque, tema, tipografia, copy por imagem) decidida pelo diretor de
// arte (1 chamada de IA, lendo descricao + TODAS as fotos). O robo chama 1x por
// produto antes de gerar os slots, e injeta o brief nas 4 geracoes -> consistencia.
//
// Persistido em ProductReview.imageArtDirection: regerar 1 slot rejeitado reusa a
// MESMA identidade dos outros 3. Use ?force=1 (ou body.force) para regerar.
// Auth: token scope "robot" na query.
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") || "";
  const payload = await verifyToken(token);
  if (payload?.scope !== "robot" || !payload.projectId) {
    return NextResponse.json({ ok: false, error: "Token do robo invalido." }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const productId = String(body?.productId || "");
  const force = Boolean(body?.force) || request.nextUrl.searchParams.get("force") === "1";
  if (!productId) {
    return NextResponse.json({ ok: false, error: "Informe productId." }, { status: 400 });
  }

  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    include: {
      candidates: true,
      decisions: { orderBy: { createdAt: "desc" }, take: 1 },
      aiGenerations: { orderBy: { createdAt: "desc" }, take: 1 },
    },
  });
  if (!product || product.projectId !== payload.projectId) {
    return NextResponse.json({ ok: false, error: "Produto nao encontrado neste projeto." }, { status: 404 });
  }

  // Reune as fontes do produto, igual ao /pending (anuncio vinculado ou foto manual).
  const latestDecision = product.decisions[0];
  const linked = latestDecision?.candidateId
    ? product.candidates.find((c) => c.id === latestDecision.candidateId)
    : null;
  const photoUrls = resolveAiReferenceUrls({
    aiReferenceSource: product.aiReferenceSource,
    aiReferenceImages: product.aiReferenceImages,
    referencePhotoUrls: product.referencePhotoUrls,
    manualPhotoUrl: product.manualPhotoUrl,
    candidate: linked
  });
  if (!photoUrls.length) {
    return NextResponse.json({ ok: false, error: "Produto sem foto de referencia." }, { status: 422 });
  }

  // Cache: ja temos a direcao de arte e nao foi pedido force -> devolve a salva.
  if (product.imageArtDirection && !force) {
    const artDirection = pinProjectPhotoAccent(fromJsonString<ArtDirection>(product.imageArtDirection, {}), product.projectId) as ArtDirection;
    return NextResponse.json({
      ok: true,
      cached: true,
      artDirection,
      refsPorSlot: refsPorSlot(photoUrls, artDirection),
    });
  }

  const ai = product.aiGenerations[0];
  const title = (ai?.titleSeo || product.originalName || "Produto").trim();
  // 4000 (era 1500): espelha text-image-worker.ts e /api/images/pending. Em 1500 a
  // secao Modo de Uso ficava fora em qualquer descricao um pouco maior que a media,
  // e e dela que sai img4_ambiente.uso.
  const desc = (stripHtml(ai?.descriptionHtml) || [product.brand, product.sku].filter(Boolean).join(" ")).slice(0, 4000);

  try {
    const { artDirection: generated, raw } = await generateArtDirection({ title, desc, photoUrls });
    const artDirection = pinProjectPhotoAccent(generated, product.projectId) as ArtDirection;
    await prisma.productReview.update({
      where: { id: productId },
      data: { imageArtDirection: JSON.stringify(artDirection), imageArtDirectionAt: new Date() },
    });
    return NextResponse.json({
      ok: true,
      cached: false,
      artDirection,
      refsPorSlot: refsPorSlot(photoUrls, artDirection),
      rawSize: raw.length,
    });
  } catch (error: any) {
    // O robo faz fallback (gera sem brief) se a direcao de arte falhar.
    return NextResponse.json({ ok: false, error: String(error?.message || error) }, { status: 502 });
  }
}
