import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { normalizeName } from "@/lib/utils";
import { prisma } from "@/lib/prisma";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";
import { verifyOpportunityBrowserPrerequisites } from "@/lib/opportunities/browser-prerequisites";
import { parseCurrentOpportunityDecisionAudit } from "@/lib/opportunities/decision-audit";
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
  operationId: string;
  manualReason?: string;
  minimumPrice?: number;
  initialStock: number;
  weight?: number;
  dimensions?: { height: number; width: number; length: number };
};

type ConfirmedProfile = ApparelOpportunityProfile & { garmentType: string; audience: string };

type FinalistPromotionAudit = {
  productReviewId: string;
  pricingUrl: string;
};

function jsonError(error: string, status: number, code?: string) {
  return NextResponse.json({ ok: false, ...(code ? { code } : {}), error }, { status });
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
  if (!isRecord(parsed) || !exactKeys(
    parsed,
    ["cost", "initialStock", "operationId"],
    ["manualReason", "minimumPrice", "weight", "dimensions"]
  )) {
    return null;
  }
  if (typeof parsed.operationId !== "string" || !/^[A-Za-z0-9_-]{16,80}$/u.test(parsed.operationId)) return null;
  if ("manualReason" in parsed && typeof parsed.manualReason !== "string") return null;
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
  return {
    ...parsed,
    ...(typeof parsed.manualReason === "string"
      ? { manualReason: parsed.manualReason.trim().replace(/\s+/gu, " ") }
      : {})
  } as FinalistInput;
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

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function finalistRequestHash(input: FinalistInput): string {
  return sha256(JSON.stringify({
    cost: input.cost,
    minimumPrice: input.minimumPrice ?? null,
    initialStock: input.initialStock,
    weight: input.weight ?? null,
    dimensions: input.dimensions ?? null,
    manualReason: input.manualReason ?? null
  }));
}

function auditResult(
  audit: { rawPayload: string | null; contentHash: string } | null,
  input: { itemId: string; batchId: string; operationId: string; projectId: string; requestHash: string }
): FinalistPromotionAudit | null {
  if (!audit?.rawPayload || sha256(audit.rawPayload) !== audit.contentHash) return null;
  try {
    const parsed: unknown = JSON.parse(audit.rawPayload);
    if (!isRecord(parsed) || parsed.evidenceType !== "finalist_promotion" ||
      parsed.itemId !== input.itemId || parsed.batchId !== input.batchId ||
      parsed.operationId !== input.operationId || typeof parsed.productReviewId !== "string" ||
      !parsed.productReviewId || parsed.requestHash !== input.requestHash ||
      !/^[a-f0-9]{64}$/u.test(String(parsed.decisionHash ?? ""))) return null;
    return {
      productReviewId: parsed.productReviewId,
      pricingUrl: `/precificacao?project=${encodeURIComponent(input.projectId)}&product=${encodeURIComponent(parsed.productReviewId)}`
    };
  } catch {
    return null;
  }
}

function isRetryableTransactionError(error: unknown) {
  return isRecord(error) && (error.code === "P2034" || error.code === "P2002");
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
  const requestHash = finalistRequestHash(input);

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
          photoStatus: true,
          currentPhotoEvidenceHash: true,
          conclusion: true,
          conclusionReasons: true,
          finalistProductReviewId: true,
          batch: { select: { id: true, projectId: true, userId: true, studyType: true, status: true } },
          researchQueries: {
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: { id: true, queryText: true, purpose: true, status: true }
          },
          evidences: {
            where: {
              batchId: item.batchId,
              OR: [
                { source: "catalog", evidenceKey: `catalog-photo:${id}` },
                { evidenceKey: `profile-confirmation:${id}` }
              ]
            },
            orderBy: [{ capturedAt: "desc" }, { id: "desc" }],
            select: { source: true, evidenceKey: true, contentHash: true, rawPayload: true }
          }
        }
      });
      if (!current || current.batchId !== item.batchId) return { state: "scope_conflict" as const };
      const evidenceKey = `finalist-promotion:${current.id}:${input.operationId}`;
      const existingAuditRecord = await tx.sourcingEvidence.findFirst({
        where: {
          batchId: current.batchId,
          itemId: current.id,
          source: "human_decision",
          evidenceKey,
          batch: scope.batch
        },
        select: { rawPayload: true, contentHash: true }
      });
      if (existingAuditRecord) {
        const existingAudit = auditResult(existingAuditRecord, {
          itemId: current.id,
          batchId: current.batchId,
          operationId: input.operationId,
          projectId: project.id,
          requestHash
        });
        return existingAudit
          ? { state: "idempotent" as const, ...existingAudit }
          : { state: "audit_conflict" as const };
      }
      if (current.batch.status !== "completed") return { state: "study_conflict" as const };
      const decision = parseCurrentOpportunityDecisionAudit(current.conclusion, current.conclusionReasons);
      if (!decision || !current.conclusionReasons) return { state: "decision_conflict" as const };
      if (current.conclusion === "investigate_first") {
        if (input.manualReason !== undefined) return { state: "manual_reason_not_allowed" as const };
      } else if (!input.manualReason || input.manualReason.length < 10 || input.manualReason.length > 500 ||
        /[\u0000-\u001f\u007f]/u.test(input.manualReason)) {
        return { state: "manual_reason_required" as const };
      }
      if (current.researchQueries.some((query) => query.status !== "completed") ||
        !verifyOpportunityBrowserPrerequisites(current)) {
        return { state: "profile_confirmation_conflict" as const };
      }
      const profile = parseConfirmedProfile(current.profileJson);
      if (!profile) return { state: "profile_conflict" as const };

      const promotedAt = new Date().toISOString();
      const conclusionReasonsHash = sha256(current.conclusionReasons);
      const decisionHash = sha256(JSON.stringify({
        conclusion: current.conclusion,
        conclusionReasons: current.conclusionReasons,
        profileConfirmationHash: verifyOpportunityBrowserPrerequisites(current)?.profileConfirmationHash
      }));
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
          decisionHash,
          operationId: input.operationId,
          manualReason: input.manualReason ?? null,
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
        where: {
          id: current.id,
          batchId: current.batchId,
          conclusion: current.conclusion,
          conclusionReasons: current.conclusionReasons,
          profileJson: current.profileJson,
          currentPhotoEvidenceHash: current.currentPhotoEvidenceHash,
          batch: { ...scope.batch, status: "completed" }
        },
        data: { finalistProductReviewId: product.id }
      });
      if (linked.count !== 1) throw new Error("finalist scope changed");
      const auditPayload = JSON.stringify({
        evidenceType: "finalist_promotion",
        operationId: input.operationId,
        itemId: current.id,
        batchId: current.batchId,
        previousConclusion: current.conclusion,
        conclusionReasonsHash,
        decisionHash,
        requestHash,
        manualReason: input.manualReason ?? null,
        actor: { id: user.id, email: user.email },
        promotedAt,
        productReviewId: product.id
      });
      await tx.sourcingEvidence.create({
        data: {
          batchId: current.batchId,
          itemId: current.id,
          queryId: null,
          source: "human_decision",
          evidenceKey,
          rawPayload: auditPayload,
          contentHash: sha256(auditPayload),
          capturedAt: new Date(promotedAt),
          staleAt: null
        }
      });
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
    if (result.state === "study_conflict") {
      return jsonError("Conclua o estudo antes de promover o finalista.", 409, "study_not_completed");
    }
    if (result.state === "decision_conflict") {
      return jsonError("Conclua o estudo com uma decisao pilot-v1 atual antes de promover o finalista.", 409, "decision_not_current");
    }
    if (result.state === "manual_reason_required") {
      return jsonError("Explique a escolha manual em um motivo entre 10 e 500 caracteres.", 400, "manual_reason_required");
    }
    if (result.state === "manual_reason_not_allowed") {
      return jsonError("Nao envie motivo manual para a conclusao Investigar primeiro.", 400, "manual_reason_not_allowed");
    }
    if (result.state === "audit_conflict") {
      return jsonError("A operacao informada ja possui uma auditoria invalida ou incompatível.", 409, "operation_conflict");
    }
    if (result.state === "idempotent") {
      return NextResponse.json({
        ok: true,
        productReviewId: result.productReviewId,
        pricingUrl: result.pricingUrl,
        idempotent: true
      });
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
