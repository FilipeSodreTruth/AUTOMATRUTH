import { createHash, randomUUID } from "node:crypto";
import { ImageRevisionError, saveGeneratedImage } from "@/lib/image-revisions";
import { NextRequest, NextResponse } from "next/server";
import { verifyToken } from "@/lib/auth-token";
import { prisma } from "@/lib/prisma";
import { GENERATED_SLOTS, REFERENCE_SLOTS } from "@/lib/image-roles";
import { FURNITURE_AMBIENT_SLOT, FURNITURE_BASE_SLOT, imageSetOf, readyFurnitureBase, validImageSlot } from "@/lib/image-sets";
import { uploadImage, deleteImage } from "@/lib/supabase-storage";
import { imageBudget, normalizeUploadedImage, imageFormatMeta } from "@/lib/image-budget";
import { imageGenerationToken } from "@/lib/image-generation-token";
import { checkImageFidelity } from "@/lib/image-fidelity-check";

export const dynamic = "force-dynamic";

const VALID_SLOTS = new Set<string>([...GENERATED_SLOTS, ...REFERENCE_SLOTS]);

// O robo devolve uma imagem gerada (PNG em base64). Sobe pro Supabase Storage e
// registra/atualiza a ProductImage com status "pending_review" (revisao humana).
// Auth: token scope "robot" na query.
export async function POST(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") || "";
  const payload = await verifyToken(token);
  if (payload?.scope !== "robot" || !payload.projectId) {
    return NextResponse.json({ ok: false, error: "Token do robo invalido." }, { status: 401 });
  }

  let body: any;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Corpo JSON invalido." }, { status: 400 });
  }

  const productId = String(body?.productId || "").trim();
  const slot = String(body?.slot || "").trim();
  const imageBase64 = String(body?.imageBase64 || "");
  if (!productId || !VALID_SLOTS.has(slot) || !imageBase64) {
    return NextResponse.json(
      { ok: false, error: "Informe productId, slot valido (1-fundo-branco...6-referencia-2) e imageBase64." },
      { status: 400 }
    );
  }

  // Garante que o produto existe e pertence ao projeto do token.
  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    select: { id: true, projectId: true, imageGenApproved: true, project: { select: { erp: true, imageSet: true, owner: { select: { clientAccountId: true } } } } },
  });
  if (!product || product.projectId !== payload.projectId) {
    return NextResponse.json({ ok: false, error: "Produto nao encontrado neste projeto." }, { status: 404 });
  }
  const setId = imageSetOf(product.project);
  if (!validImageSlot(setId, slot)) return NextResponse.json({ ok: false, error: "Slot inválido para o conjunto deste projeto." }, { status: 400 });
  if (setId === "moveis" && !product.imageGenApproved) {
    return NextResponse.json({ ok: false, error: "Geração de imagens não liberada." }, { status: 409 });
  }
  const suppliedBase = String(body?.refImageUrl || "");
  const currentHoverBase = async () => {
    const base = await prisma.productImage.findUnique({ where: { productReviewId_slot: { productReviewId: productId, slot: FURNITURE_BASE_SLOT } } });
    return readyFurnitureBase(base ? [base] : [])?.publicUrl ?? null;
  };
  if (setId === "moveis" && slot === FURNITURE_AMBIENT_SLOT && (!suppliedBase || suppliedBase !== await currentHoverBase())) {
    return NextResponse.json({ ok: false, error: "A capa mudou ou ainda não foi gerada. Refaça a ambientada usando a capa atual." }, { status: 409 });
  }

  const claimed = await prisma.productImage.findUnique({where:{productReviewId_slot:{productReviewId:productId,slot}}});
  const generationId = typeof body.generationId === "string" ? body.generationId : null;
  // A resposta pode se perder após o commit. Cada tentativa usa um objeto
  // distinto para que a limpeza de uma corrida nunca apague a foto vencedora.
  const delivery = createHash("sha256").update(generationId || "").digest("hex").slice(0, 32);
  const prefix = `${payload.projectId}/${productId}/${slot}-${delivery}-`;
  const receipt = (row: typeof claimed) => {
    if (!generationId || !row?.storagePath?.startsWith(prefix) || !row.publicUrl ||
        !["approved", "pending_review"].includes(row.status)) return null;
    return NextResponse.json({ ok: true, image: { id: row.id, slot, publicUrl: row.publicUrl } });
  };
  const previous = receipt(claimed);
  if (previous) return previous;
  if (!claimed || claimed.status !== "generating" || (!generationId || claimed.generationId !== generationId)) {
    return NextResponse.json({ok:false,cancelled:true,error:"Esta geração foi substituída ou o robô precisa ser atualizado."},{status:409});
  }

  if ((REFERENCE_SLOTS as readonly string[]).includes(slot) && body.claimToken !== imageGenerationToken(claimed)) {
    return NextResponse.json({ok:false,cancelled:true,error:"A referência mudou ou o robô precisa ser atualizado."},{status:409});
  }

  // base64 -> bytes (aceita data URL "data:image/png;base64,....").
  const base64 = imageBase64.includes(",") ? imageBase64.slice(imageBase64.indexOf(",") + 1) : imageBase64;
  const bytes = new Uint8Array(Buffer.from(base64, "base64"));
  if (!bytes.length) {
    return NextResponse.json({ ok: false, error: "imageBase64 vazio ou invalido." }, { status: 400 });
  }

  // Normaliza (1200x1200) e comprime ao teto do ERP do projeto antes de subir.
  // Bytes que o sharp nao consegue decodificar (corrompidos/nao-imagem) -> 422 limpo.
  let enc: Awaited<ReturnType<typeof normalizeUploadedImage>>;
  try {
    enc = await normalizeUploadedImage(bytes, imageBudget(product.project?.erp));
  } catch {
    return NextResponse.json({ ok: false, error: "Imagem invalida (nao foi possivel processar)." }, { status: 422 });
  }
  const { ext, contentType } = imageFormatMeta(enc.format);
  const storagePath = `${prefix}${randomUUID()}.${ext}`;
  let publicUrl: string;
  try {
    ({ publicUrl } = await uploadImage(storagePath, enc.bytes, contentType));
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || "Falha no upload." }, { status: 502 });
  }
  // Email REAL da conta Codex/ChatGPT (robo lendo auth.json - readCodexAccountIdentity
  // em codex-image-lib.mjs). Gravado NA IMAGEM (nao so no snapshot CodexUsage abaixo)
  // pra responder "qual conta gerou isto" por projeto/pessoa sem cruzar horario com
  // um singleton que so guarda o ULTIMO valor. Robo antigo nao manda -> fica null.
  const codexAccountEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(body?.codexAccountEmail || ""))
    ? String(body.codexAccountEmail).trim().toLowerCase()
    : null;

  const tokens = body?.tokens || null;
  const data = {
    label: body?.label ? String(body.label) : null,
    status: "pending_review",
    storagePath,
    publicUrl,
    refImageUrl: body?.refImageUrl ? String(body.refImageUrl) : null,
    promptUsed: body?.promptUsed ? String(body.promptUsed) : null,
    tokensTotal: Number.isFinite(tokens?.total) ? Math.round(tokens.total) : null,
    tokensInput: Number.isFinite(tokens?.input) ? Math.round(tokens.input) : null,
    tokensOutput: Number.isFinite(tokens?.output) ? Math.round(tokens.output) : null,
    codexAccountEmail,
    error: null,
    // A versao corrigida chegou: limpa o motivo da rejeicao anterior.
    rejectionReason: null,
    fidelityWarning: null
  };

  let image;
  try {
    image = await saveGeneratedImage({productId, slot, generationId, data, furniture: setId === "moveis",
      appliedCorrections: Array.isArray(body.appliedCorrections) ? body.appliedCorrections.filter((entry:any) => entry && typeof entry.text === "string") : undefined,
      referenceUrls: Array.isArray(body.referenceUrls) ? body.referenceUrls.filter((u:unknown):u is string=>typeof u === "string").slice(0,16) : [data.refImageUrl].filter((u):u is string=>Boolean(u)),
    });
  } catch(error) {
    if(error instanceof ImageRevisionError) {
      await deleteImage(storagePath);
      const winner = receipt(await prisma.productImage.findUnique({
        where: { productReviewId_slot: { productReviewId: productId, slot } }
      }));
      if (winner) return winner;
      return NextResponse.json({ok:false,cancelled:true,error:error.message},{status:error.status});
    }
    throw error;
  }

  // Checagem de fidelidade: so a 4-ambientada, so sinaliza (nunca bloqueia). Ver
  // lib/image-fidelity-check.ts - motivo de escopo em lib/image-art-direction.ts.
  let fidelityWarning: string | null = null;
  if (slot === "4-ambientada" && data.refImageUrl) {
    const check = await checkImageFidelity({ referenceUrl: data.refImageUrl, generatedUrl: publicUrl });
    if (!check.ok && check.motivo) {
      fidelityWarning = check.motivo;
      await prisma.productImage.updateMany({ where: { id: image.id, publicUrl }, data: { fidelityWarning } });
    }
  }

  // Snapshot dos limites de taxa da assinatura (singleton), se o robo enviou.
  const rl = body?.rateLimits;
  if (rl?.primary || rl?.secondary) {
    const toDate = (sec: unknown) => (typeof sec === "number" && Number.isFinite(sec) ? new Date(sec * 1000) : null);
    const snapshot = {
      planType: rl.plan_type ? String(rl.plan_type) : null,
      primaryPercent: typeof rl.primary?.used_percent === "number" && Number.isFinite(rl.primary.used_percent) ? rl.primary.used_percent : null,
      primaryWindowMin: typeof rl.primary?.window_minutes === "number" && Number.isFinite(rl.primary.window_minutes) ? Math.round(rl.primary.window_minutes) : null,
      primaryResetsAt: toDate(rl.primary?.resets_at),
      secondaryPercent: typeof rl.secondary?.used_percent === "number" && Number.isFinite(rl.secondary.used_percent) ? rl.secondary.used_percent : null,
      secondaryWindowMin: typeof rl.secondary?.window_minutes === "number" && Number.isFinite(rl.secondary.window_minutes) ? Math.round(rl.secondary.window_minutes) : null,
      secondaryResetsAt: toDate(rl.secondary?.resets_at),
    };
    const usageId = codexAccountEmail || payload.sub || "default";
    await prisma.codexUsage.upsert({ where: { id: usageId }, create: { id: usageId, ...snapshot }, update: snapshot });
  }

  // Imagem entregue = zera a contagem de recusas de politica: so interessa
  // recusa CONSECUTIVA, senao um "nao" de horas atras somaria com um de agora e
  // o produto degradaria sem motivo (ver ProductReview.blockRetryCount).
  await prisma.productReview.updateMany({
    where: { id: productId, blockRetryCount: { not: 0 } },
    data: { blockRetryCount: 0 }
  });

  return NextResponse.json({ ok: true, image: { id: image.id, slot, publicUrl, tokensTotal: data.tokensTotal, fidelityWarning } });
}
