import { createHash } from "node:crypto";
import sharp from "sharp";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";
import {
  deleteObject,
  downloadPrivateObject,
  OPPORTUNITY_STORAGE_BUCKET,
  uploadPrivateObject
} from "@/lib/supabase-storage";

export const dynamic = "force-dynamic";

const PHOTO_MAX_BYTES = 12_582_912;
const PHOTO_URL_PREFIX = "/api/opportunities/items";
const PNG_MAGIC = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_MAGIC = new Uint8Array([0xff, 0xd8, 0xff]);

type ConfirmedCrop = { page: number; x: number; y: number; width: number; height: number };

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

function parseCrop(form: FormData, sourcePage: number | null): ConfirmedCrop | null {
  const page = parsePositiveFinite(form.get("page"));
  const x = parsePositiveFinite(form.get("x"));
  const y = parsePositiveFinite(form.get("y"));
  const width = parsePositiveFinite(form.get("width"));
  const height = parsePositiveFinite(form.get("height"));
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
    height === null
  ) {
    return null;
  }
  return { page, x, y, width, height };
}

function privatePath(projectId: string, batchId: string, itemId: string): string {
  return `opportunities/${projectId}/${batchId}/items/${itemId}.png`;
}

function authorizedPhotoUrl(itemId: string): string {
  return `${PHOTO_URL_PREFIX}/${encodeURIComponent(itemId)}/photo`;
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

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const loaded = await loadScopedItem(id, true);
  if (loaded.error) return loaded.error;
  const item = loaded.item!;
  const storagePath = privatePath(loaded.project!.id, item.batchId, item.id);

  try {
    const { bytes, contentType } = await downloadPrivateObject(OPPORTUNITY_STORAGE_BUCKET, storagePath);
    const safeContentType = contentType === "image/jpeg" ? "image/jpeg" : "image/png";
    return new Response(bytes as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type": safeContentType,
        "Cache-Control": "private, no-store",
        "Content-Disposition": `inline; filename="recorte-${item.id.replace(/[^a-zA-Z0-9_-]/g, "_")}.png"`,
        "Content-Length": String(bytes.byteLength)
      }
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

  const form = await request.formData().catch(() => null);
  if (!form) return jsonError("Envie o recorte em multipart/form-data.", 400);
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

  const inputBytes = new Uint8Array(await image.arrayBuffer());
  const validMagic = image.type === "image/png"
    ? hasMagic(inputBytes, PNG_MAGIC)
    : hasMagic(inputBytes, JPEG_MAGIC);
  if (!validMagic) return jsonError("O conteudo do recorte nao corresponde ao tipo informado.", 400);

  let storedBytes: Uint8Array;
  try {
    storedBytes = new Uint8Array(await sharp(inputBytes, {
      failOn: "warning",
      limitInputPixels: 40_000_000
    }).png().toBuffer());
  } catch {
    return jsonError("O arquivo de imagem enviado e invalido.", 400);
  }

  const storagePath = privatePath(project.id, item.batchId, item.id);
  const photoUrl = authorizedPhotoUrl(item.id);
  const cropJson = JSON.stringify(crop);
  const contentHash = createHash("sha256").update(storedBytes).update("\0").update(cropJson).digest("hex");
  const rawPayload = JSON.stringify({
    crop,
    storagePath,
    photoUrl,
    contentType: "image/png"
  });

  try {
    await uploadPrivateObject(OPPORTUNITY_STORAGE_BUCKET, storagePath, storedBytes, "image/png");
  } catch {
    return jsonError("Falha ao armazenar o recorte.", 502);
  }

  try {
    await prisma.$transaction(async (tx) => {
      await tx.sourcingItem.update({
        where: { id: item.id },
        data: { photoUrl, photoStatus: "confirmed" }
      });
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
          visualUrl: photoUrl,
          rawPayload,
          contentHash,
          capturedAt: new Date()
        }
      });
    });
  } catch {
    try {
      await deleteObject(storagePath, OPPORTUNITY_STORAGE_BUCKET);
    } catch (cleanupError) {
      console.error("Falha ao limpar recorte apos erro na confirmacao.", cleanupError);
    }
    return jsonError("Falha ao confirmar o recorte.", 500);
  }

  return NextResponse.json({ ok: true, photoUrl, photoStatus: "confirmed" });
}
