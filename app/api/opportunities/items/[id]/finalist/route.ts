import { NextResponse } from "next/server";
import { normalizeName } from "@/lib/utils";
import { prisma } from "@/lib/prisma";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";
import type { ApparelOpportunityProfile } from "@/lib/opportunities/profile";

export const dynamic = "force-dynamic";

const JSON_MAX_BYTES = 4_096;
const MAX_MONEY = 100_000_000;
const MAX_STOCK = 1_000_000;
const MAX_WEIGHT_KG = 1_000;
const MAX_DIMENSION_CM = 1_000;
const MAX_TRANSACTION_ATTEMPTS = 3;

type FinalistInput = {
  cost: number;
  minimumPrice?: number;
  initialStock: number;
  weight?: number;
  dimensions?: { height: number; width: number; length: number };
};

type ConfirmedProfile = ApparelOpportunityProfile & { garmentType: string; audience: string };

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function exactKeys(value: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []) {
  const keys = Object.keys(value);
  return required.every((key) => keys.includes(key)) &&
    keys.every((key) => required.includes(key) || optional.includes(key));
}

function positiveFinite(value: unknown, maximum: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= maximum;
}

async function parseInput(request: Request): Promise<FinalistInput | null> {
  const mediaType = (request.headers.get("content-type") || "").split(";", 1)[0].trim().toLowerCase();
  if (mediaType !== "application/json") return null;
  const declaredLength = request.headers.get("content-length");
  if (declaredLength !== null) {
    const length = Number(declaredLength);
    if (!Number.isSafeInteger(length) || length < 0 || length > JSON_MAX_BYTES) return null;
  }
  const text = await request.text().catch(() => "");
  if (!text || new TextEncoder().encode(text).byteLength > JSON_MAX_BYTES) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !exactKeys(parsed, ["cost", "initialStock"], ["minimumPrice", "weight", "dimensions"])) {
    return null;
  }
  if (!positiveFinite(parsed.cost, MAX_MONEY) ||
    typeof parsed.initialStock !== "number" || !Number.isSafeInteger(parsed.initialStock) ||
    parsed.initialStock <= 0 || parsed.initialStock > MAX_STOCK) {
    return null;
  }
  if ("minimumPrice" in parsed && !positiveFinite(parsed.minimumPrice, MAX_MONEY)) return null;
  if ("weight" in parsed && !positiveFinite(parsed.weight, MAX_WEIGHT_KG)) return null;
  if ("dimensions" in parsed) {
    if (!isRecord(parsed.dimensions) || !exactKeys(parsed.dimensions, ["height", "width", "length"]) ||
      !positiveFinite(parsed.dimensions.height, MAX_DIMENSION_CM) ||
      !positiveFinite(parsed.dimensions.width, MAX_DIMENSION_CM) ||
      !positiveFinite(parsed.dimensions.length, MAX_DIMENSION_CM)) {
      return null;
    }
  }
  return parsed as FinalistInput;
}

function parseConfirmedProfile(raw: string | null): ConfirmedProfile | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw ?? "");
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const requiredStrings = ["productCode", "garmentType", "audience"] as const;
  const nullableStrings = ["brand", "fabricLine"] as const;
  if (requiredStrings.some((key) => typeof parsed[key] !== "string" || !parsed[key].trim()) ||
    nullableStrings.some((key) => parsed[key] !== null && typeof parsed[key] !== "string") ||
    !Array.isArray(parsed.sizes) || parsed.sizes.some((entry) => typeof entry !== "string") ||
    !Array.isArray(parsed.colors) || parsed.colors.some((entry) => typeof entry !== "string") ||
    !Array.isArray(parsed.features)) {
    return null;
  }
  return parsed as ConfirmedProfile;
}

function matchesProfileConfirmation(rawPayload: string | null, profile: ConfirmedProfile): boolean {
  try {
    const parsed: unknown = JSON.parse(rawPayload ?? "null");
    return isRecord(parsed) && JSON.stringify(parsed.profile) === JSON.stringify(profile);
  } catch {
    return false;
  }
}

function isRetryableTransactionError(error: unknown) {
  return isRecord(error) && error.code === "P2034";
}

async function serializable<T>(operation: () => Promise<T>): Promise<T> {
  for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
    try {
      return await operation();
    } catch (error) {
      if (!isRetryableTransactionError(error) || attempt === MAX_TRANSACTION_ATTEMPTS) throw error;
    }
  }
  throw new Error("unreachable");
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return jsonError("Nao autenticado.", 401);
  if (!isAdmin(user)) return jsonError("Apenas administradores podem promover finalistas.", 403);
  const project = await getCurrentProject(user);
  if (!project) return jsonError("Selecione um projeto.", 400);
  const { id } = await context.params;
  const scope = {
    id,
    batch: { projectId: project.id, userId: user.id, studyType: "catalog_opportunity" }
  };
  const item = await prisma.sourcingItem.findFirst({
    where: scope,
    select: { id: true, batchId: true }
  });
  if (!item) return jsonError("Item nao encontrado.", 404);
  const input = await parseInput(request);
  if (!input) return jsonError("Dados financeiros ou de embalagem invalidos.", 400);

  try {
    const result = await serializable(() => prisma.$transaction(async (tx) => {
      const current = await tx.sourcingItem.findFirst({
        where: { ...scope, batchId: item.batchId },
        select: {
          id: true,
          batchId: true,
          inputName: true,
          sourceCode: true,
          profileJson: true,
          conclusion: true,
          finalistProductReviewId: true,
          batch: { select: { id: true, projectId: true, userId: true, studyType: true } },
          evidences: {
            where: {
              batchId: item.batchId,
              evidenceKey: `profile-confirmation:${id}`
            },
            orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
            take: 1,
            select: { id: true, evidenceKey: true, rawPayload: true }
          }
        }
      });
      if (!current || current.batchId !== item.batchId) return { state: "scope_conflict" as const };
      const profile = parseConfirmedProfile(current.profileJson);
      if (!profile) return { state: "profile_conflict" as const };
      if (!matchesProfileConfirmation(current.evidences[0]?.rawPayload ?? null, profile)) {
        return { state: "profile_confirmation_conflict" as const };
      }

      const promotedAt = new Date().toISOString();
      const rawSpreadsheetData = JSON.stringify({
        Codigo: profile.productCode || current.sourceCode || undefined,
        Nome: current.inputName,
        Marca: profile.brand || undefined,
        TipoProduto: profile.garmentType || undefined,
        Custo: input.cost,
        ...(input.minimumPrice === undefined ? {} : { "Preço": input.minimumPrice }),
        Estoque: input.initialStock,
        ...(input.weight === undefined ? {} : { PesoBruto: input.weight }),
        ...(input.dimensions === undefined ? {} : {
          Altura: input.dimensions.height,
          Largura: input.dimensions.width,
          Profundidade: input.dimensions.length
        }),
        opportunity: {
          itemId: current.id,
          batchId: current.batchId,
          promotedByUserId: user.id,
          promotedByEmail: user.email,
          promotedAt,
          conclusion: current.conclusion,
          profile
        }
      });
      const rowId = `opportunity-${current.id}`;
      const productData = {
        projectId: project.id,
        originalName: current.inputName,
        normalizedName: normalizeName(current.inputName),
        sku: profile.productCode || current.sourceCode || null,
        brand: profile.brand || null,
        productType: profile.garmentType || null,
        relationType: "simple",
        cost: input.cost,
        price: input.minimumPrice ?? null,
        stock: input.initialStock,
        rawSpreadsheetData,
        status: "pending_review"
      };
      const product = await tx.productReview.upsert({
        where: { projectId_rowId: { projectId: project.id, rowId } },
        create: { rowId, ...productData },
        update: productData
      });
      const linked = await tx.sourcingItem.updateMany({
        where: { id: current.id, batchId: current.batchId, batch: scope.batch },
        data: { finalistProductReviewId: product.id }
      });
      if (linked.count !== 1) throw new Error("finalist scope changed");
      return { state: "promoted" as const, productReviewId: product.id };
    }, { isolationLevel: "Serializable" }));

    if (result.state === "scope_conflict") {
      return jsonError("O item mudou de projeto ou de lote durante a promocao.", 409);
    }
    if (result.state === "profile_conflict") {
      return jsonError("Confirme um perfil valido antes de promover o finalista.", 409);
    }
    if (result.state === "profile_confirmation_conflict") {
      return jsonError("Confirme novamente o perfil atual antes de promover o finalista.", 409);
    }
    return NextResponse.json({
      ok: true,
      productReviewId: result.productReviewId,
      pricingUrl: `/precificacao?project=${encodeURIComponent(project.id)}&product=${encodeURIComponent(result.productReviewId)}`
    });
  } catch {
    return jsonError("Falha ao promover o finalista.", 500);
  }
}
