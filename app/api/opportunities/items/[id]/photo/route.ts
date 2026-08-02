import { createHash } from "node:crypto";
import sharp from "sharp";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentProject } from "@/lib/project-context";
import { getPrivatePdfPageSize } from "@/lib/opportunities/pdf-page";
import { invalidateOpportunityDependents } from "@/lib/opportunities/invalidate-dependent-state";
import { getSessionUser, isAdmin } from "@/lib/session";
import {
  OPPORTUNITY_STORAGE_BUCKET,
  deleteObject,
  streamPrivateObject,
  uploadPrivateObject
} from "@/lib/supabase-storage";

export const dynamic = "force-dynamic";

const PHOTO_MAX_BYTES = 12_582_912;
const FORM_MAX_BYTES = PHOTO_MAX_BYTES + 65_536;
const FORM_TEXT_MAX_BYTES = 64;
const IMAGE_DIMENSION_TOLERANCE = 1;
const PAGE_DIMENSION_TOLERANCE = 1;
const PHOTO_URL_PREFIX = "/api/opportunities/items";
const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = new Uint8Array([0xff, 0xd8, 0xff]);

const FORM_FIELDS = new Set([
  "confirm", "image", "page", "x", "y", "width", "height", "pageWidth", "pageHeight", "renderScale"
]);

type ConfirmedCrop = {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
  pageWidth: number;
  pageHeight: number;
  renderScale: number;
};

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

function isUploadedFile(value: FormDataEntryValue | null): value is File {
  return value !== null && typeof value !== "string";
}

function hasMagic(bytes: Uint8Array, magic: Uint8Array): boolean {
  return magic.every((value, index) => bytes[index] === value);
}

function parsePositiveFinite(value: FormDataEntryValue | null): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function parseNonNegativeFinite(value: FormDataEntryValue | null): number | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

function parseCrop(form: FormData, sourcePage: number | null): ConfirmedCrop | null {
  const page = parsePositiveFinite(form.get("page"));
  const x = parseNonNegativeFinite(form.get("x"));
  const y = parseNonNegativeFinite(form.get("y"));
  const width = parsePositiveFinite(form.get("width"));
  const height = parsePositiveFinite(form.get("height"));
  const pageWidth = parsePositiveFinite(form.get("pageWidth"));
  const pageHeight = parsePositiveFinite(form.get("pageHeight"));
  const renderScale = parsePositiveFinite(form.get("renderScale"));
  if (
    sourcePage === null ||
    !Number.isInteger(sourcePage) ||
    sourcePage <= 0 ||
    page === null ||
    !Number.isInteger(page) ||
    page !== sourcePage ||
    x === null ||
    y === null ||
    width === null ||
    height === null ||
    pageWidth === null ||
    pageHeight === null ||
    renderScale === null ||
    renderScale < 0.25 ||
    renderScale > 4
  ) {
    return null;
  }
  return { page, x, y, width, height, pageWidth, pageHeight, renderScale };
}

function immutablePrivatePath(projectId: string, batchId: string, itemId: string, contentHash: string): string {
  return `opportunities/${projectId}/${batchId}/items/${itemId}/evidence/${contentHash}.png`;
}

function authorizedPhotoUrl(itemId: string): string {
  return `${PHOTO_URL_PREFIX}/${encodeURIComponent(itemId)}/photo`;
}

function evidencePhotoUrl(itemId: string, contentHash: string): string {
  return `${authorizedPhotoUrl(itemId)}?evidence=${contentHash}`;
}

function validateFormEnvelope(form: FormData): "invalid" | "too-large" | null {
  let total = 0;
  const seen = new Map<string, number>();
  for (const [key, value] of form.entries()) {
    if (!FORM_FIELDS.has(key)) return "invalid";
    seen.set(key, (seen.get(key) || 0) + 1);
    if (typeof value === "string") {
      const byteLength = new TextEncoder().encode(value).byteLength;
      if (byteLength > FORM_TEXT_MAX_BYTES) return "invalid";
      total += byteLength;
    } else {
      total += value.size;
    }
    if (total > FORM_MAX_BYTES) return "too-large";
  }
  if ([...seen.values()].some((count) => count !== 1)) return "invalid";
  return null;
}

async function parseBoundedFormData(
  request: Request
): Promise<{ form: FormData | null; tooLarge: boolean }> {
  if (!request.body) return { form: null, tooLarge: false };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > FORM_MAX_BYTES) {
        await reader.cancel();
        return { form: null, tooLarge: true };
      }
      chunks.push(value);
    }
  } catch {
    return { form: null, tooLarge: false };
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  const contentType = request.headers.get("content-type");
  if (!contentType) return { form: null, tooLarge: false };
  const form = await new Response(bytes as unknown as BodyInit, {
    headers: { "Content-Type": contentType }
  }).formData().catch(() => null);
  return { form, tooLarge: false };
}

async function loadScopedItem(itemId: string, requireConfirmed = false) {
  const user = await getSessionUser();
  if (!user) return { error: jsonError("Nao autenticado.", 401) };
  if (!isAdmin(user)) return { error: jsonError("Apenas administradores podem acessar recortes.", 403) };

  const project = await getCurrentProject(user);
  if (!project) return { error: jsonError("Selecione um projeto.", 400) };

  const item = await prisma.sourcingItem.findFirst({
    where: {
      id: itemId,
      ...(requireConfirmed ? { photoStatus: "confirmed" } : {}),
      batch: {
        projectId: project.id,
        userId: user.id,
        studyType: "catalog_opportunity"
      }
    },
    include: { batch: true }
  });
  if (!item) return { error: jsonError("Item nao encontrado.", 404) };
  return { item, project };
}

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const loaded = await loadScopedItem(id, true);
  if (loaded.error) return loaded.error;
  const item = loaded.item!;
  const requestedHash = new URL(request.url).searchParams.get("evidence");
  if (requestedHash !== null && !/^[a-f0-9]{64}$/.test(requestedHash)) {
    return jsonError("Evidencia de recorte invalida.", 400);
  }
  const selectedHash = requestedHash ?? item.currentPhotoEvidenceHash;
  if (!selectedHash) return jsonError("Reconforme o recorte para definir a evidencia atual.", 409);

  const evidence = await prisma.sourcingEvidence.findFirst({
    where: {
      batchId: item.batchId,
      itemId: item.id,
      source: "catalog",
      evidenceKey: `catalog-photo:${item.id}`,
      contentHash: selectedHash
    },
    select: { contentHash: true }
  });
  if (!evidence) {
    return requestedHash
      ? jsonError("Evidencia de recorte nao encontrada.", 404)
      : jsonError("A evidencia atual do recorte nao foi encontrada; reconfirme-o.", 409);
  }
  const storagePath = immutablePrivatePath(loaded.project!.id, item.batchId, item.id, evidence.contentHash);

  try {
    const streamed = await streamPrivateObject(OPPORTUNITY_STORAGE_BUCKET, storagePath);
    const headers: Record<string, string> = {
      "Content-Type": "image/png",
      "Cache-Control": "private, no-store",
      "Content-Disposition": `inline; filename="recorte-${item.id.replace(/[^a-zA-Z0-9_-]/g, "_")}.png"`,
      "Content-Security-Policy": "sandbox; default-src 'none'; base-uri 'none'; frame-ancestors 'self'",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff"
    };
    if (streamed.contentLength !== null) headers["Content-Length"] = String(streamed.contentLength);
    return new Response(streamed.body, {
      status: 200,
      headers
    });
  } catch {
    return jsonError("Falha ao carregar o recorte.", 502);
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const loaded = await loadScopedItem(id);
  if (loaded.error) return loaded.error;
  const item = loaded.item!;
  const project = loaded.project!;
  if (item.batch.status === "completed") {
    return jsonError("O estudo concluido precisa ser reaberto antes de alterar o recorte.", 409);
  }

  const rawContentLength = request.headers.get("content-length");
  if (rawContentLength !== null) {
    const contentLength = Number(rawContentLength);
    if (!Number.isSafeInteger(contentLength) || contentLength < 0) {
      return jsonError("Content-Length invalido.", 400);
    }
    if (contentLength > FORM_MAX_BYTES) return jsonError("O formulario excede o limite permitido.", 413);
  }

  const parsedForm = await parseBoundedFormData(request);
  if (parsedForm.tooLarge) return jsonError("O formulario excede o limite permitido.", 413);
  const form = parsedForm.form;
  if (!form) return jsonError("Envie o recorte em multipart/form-data.", 400);
  const envelope = validateFormEnvelope(form);
  if (envelope === "too-large") return jsonError("O formulario excede o limite permitido.", 413);
  if (envelope === "invalid") return jsonError("O formulario contem campos invalidos.", 400);
  if (form.get("confirm") !== "true") return jsonError("Confirme explicitamente o recorte.", 400);

  const image = form.get("image");
  if (!isUploadedFile(image)) return jsonError("Envie o recorte no campo image.", 400);
  if (image.type !== "image/png" && image.type !== "image/jpeg") {
    return jsonError("O recorte deve ser PNG ou JPEG.", 400);
  }
  if (image.size === 0) return jsonError("O recorte esta vazio.", 400);
  if (image.size > PHOTO_MAX_BYTES) return jsonError("O recorte excede o limite de 12 MiB.", 413);

  const crop = parseCrop(form, item.sourcePage);
  if (!crop) return jsonError("Metadados de recorte invalidos para a pagina de origem.", 400);

  if (!item.batch.sourcePdfUrl) return jsonError("O estudo nao possui PDF de origem.", 409);
  let sourcePageSize: { width: number; height: number };
  try {
    sourcePageSize = await getPrivatePdfPageSize(
      OPPORTUNITY_STORAGE_BUCKET,
      item.batch.sourcePdfUrl,
      crop.page
    );
  } catch (error) {
    console.error("Falha tecnica ao validar pagina do PDF para o recorte.", error);
    return jsonError("Falha ao validar a pagina do PDF de origem.", 502);
  }
  const authoritativePageWidth = Math.ceil(sourcePageSize.width * crop.renderScale);
  const authoritativePageHeight = Math.ceil(sourcePageSize.height * crop.renderScale);
  if (
    Math.abs(crop.pageWidth - authoritativePageWidth) > PAGE_DIMENSION_TOLERANCE ||
    Math.abs(crop.pageHeight - authoritativePageHeight) > PAGE_DIMENSION_TOLERANCE ||
    crop.x + crop.width > authoritativePageWidth ||
    crop.y + crop.height > authoritativePageHeight
  ) {
    return jsonError("Metadados de recorte invalidos para os limites da pagina.", 400);
  }
  crop.pageWidth = authoritativePageWidth;
  crop.pageHeight = authoritativePageHeight;

  const inputBytes = new Uint8Array(await image.arrayBuffer());
  const validMagic = image.type === "image/png"
    ? hasMagic(inputBytes, PNG_MAGIC)
    : hasMagic(inputBytes, JPEG_MAGIC);
  if (!validMagic) return jsonError("O conteudo do recorte nao corresponde ao tipo informado.", 400);

  let storedBytes: Uint8Array;
  let decodedImage: { width: number; height: number };
  try {
    const normalized = await sharp(inputBytes, {
      failOn: "warning",
      limitInputPixels: 40_000_000
    }).png().toBuffer({ resolveWithObject: true });
    storedBytes = new Uint8Array(normalized.data);
    decodedImage = { width: normalized.info.width, height: normalized.info.height };
  } catch {
    return jsonError("O arquivo de imagem enviado e invalido.", 400);
  }
  if (
    Math.abs(decodedImage.width - Math.round(crop.width)) > IMAGE_DIMENSION_TOLERANCE ||
    Math.abs(decodedImage.height - Math.round(crop.height)) > IMAGE_DIMENSION_TOLERANCE
  ) {
    return jsonError("As dimensoes da imagem nao correspondem ao recorte.", 400);
  }
  if (storedBytes.byteLength > PHOTO_MAX_BYTES) {
    return jsonError("O recorte normalizado excede o limite de 12 MiB.", 413);
  }

  const photoUrl = authorizedPhotoUrl(item.id);
  const cropJson = JSON.stringify(crop);
  const contentHash = createHash("sha256").update(storedBytes).update("\0").update(cropJson).digest("hex");
  const immutableStoragePath = immutablePrivatePath(project.id, item.batchId, item.id, contentHash);
  const rawPayload = JSON.stringify({
    crop,
    decodedImage,
    immutableStoragePath,
    photoUrl,
    contentType: "image/png"
  });

  const priorEvidence = await prisma.sourcingEvidence.findUnique({
    where: {
      batchId_evidenceKey_contentHash: {
        batchId: item.batchId,
        evidenceKey: `catalog-photo:${item.id}`,
        contentHash
      }
    },
    select: { id: true }
  });

  try {
    await uploadPrivateObject(OPPORTUNITY_STORAGE_BUCKET, immutableStoragePath, storedBytes, "image/png");
  } catch {
    return jsonError("Falha ao armazenar a versao imutavel do recorte.", 502);
  }

  try {
    const activation = await prisma.$transaction(async (tx) => {
      const mutableBatch = await tx.sourcingBatch.findFirst({
        where: {
          id: item.batchId,
          projectId: project.id,
          userId: item.batch.userId,
          studyType: "catalog_opportunity"
        },
        select: { id: true, status: true }
      });
      if (!mutableBatch) return { state: "conflict" as const };
      if (mutableBatch.status === "completed") return { state: "completed" as const };
      const current = await tx.sourcingItem.findUnique({
        where: { id: item.id },
        select: { batchId: true, currentPhotoEvidenceHash: true, researchLeaseGeneration: true }
      });
      if (!current || current.batchId !== item.batchId) return { state: "conflict" as const };
      if (current.currentPhotoEvidenceHash === contentHash) return { state: "idempotent" as const };

      await tx.sourcingEvidence.upsert({
        where: {
          batchId_evidenceKey_contentHash: {
            batchId: item.batchId,
            evidenceKey: `catalog-photo:${item.id}`,
            contentHash
          }
        },
        update: {},
        create: {
          batchId: item.batchId,
          itemId: item.id,
          source: "catalog",
          evidenceKey: `catalog-photo:${item.id}`,
          visualUrl: evidencePhotoUrl(item.id, contentHash),
          rawPayload,
          contentHash,
          capturedAt: new Date()
        }
      });
      const activatedAt = new Date();
      const activated = await invalidateOpportunityDependents(tx, {
        itemId: item.id,
        batchId: item.batchId,
        expected: { currentPhotoEvidenceHash: current.currentPhotoEvidenceHash },
        data: {
          photoUrl,
          photoStatus: "confirmed",
          currentPhotoEvidenceHash: contentHash,
          profileJson: null,
          categoryId: null,
          categoryStatus: null
        },
        at: activatedAt
      });
      if (!activated) return { state: "conflict" as const };
      const activationPayload = JSON.stringify({
        itemId: item.id,
        previousPhotoEvidenceHash: current.currentPhotoEvidenceHash,
        currentPhotoEvidenceHash: contentHash,
        researchLeaseGeneration: current.researchLeaseGeneration + 1,
        activatedAt: activatedAt.toISOString()
      });
      const activationHash = createHash("sha256").update(activationPayload).digest("hex");
      await tx.sourcingEvidence.upsert({
        where: {
          batchId_evidenceKey_contentHash: {
            batchId: item.batchId,
            evidenceKey: `catalog-photo-activation:${item.id}`,
            contentHash: activationHash
          }
        },
        update: {},
        create: {
          batchId: item.batchId,
          itemId: item.id,
          source: "catalog_activation",
          evidenceKey: `catalog-photo-activation:${item.id}`,
          visualUrl: evidencePhotoUrl(item.id, contentHash),
          rawPayload: activationPayload,
          contentHash: activationHash,
          capturedAt: activatedAt
        }
      });
      return { state: "activated" as const };
    }, { isolationLevel: "Serializable" });
    if (activation.state === "completed") {
      if (!priorEvidence) {
        try {
          const adopted = await prisma.sourcingEvidence.findUnique({
            where: {
              batchId_evidenceKey_contentHash: {
                batchId: item.batchId,
                evidenceKey: `catalog-photo:${item.id}`,
                contentHash
              }
            },
            select: { id: true }
          });
          if (!adopted) await deleteObject(immutableStoragePath, OPPORTUNITY_STORAGE_BUCKET);
        } catch (error) {
          console.error("Falha ao compensar recorte rejeitado por estudo concluido.", error);
          return jsonError("O estudo foi concluido e o recorte rejeitado nao pôde ser compensado.", 500);
        }
      }
      return jsonError("O estudo foi concluido durante a confirmacao; reabra-o antes de alterar o recorte.", 409);
    }
    if (activation.state === "conflict") return jsonError("O item mudou durante a confirmacao do recorte.", 409);
  } catch {
    return jsonError("Falha ao confirmar o recorte.", 500);
  }

  return NextResponse.json({ ok: true, photoUrl, photoStatus: "confirmed" });
}
