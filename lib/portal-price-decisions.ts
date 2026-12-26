import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";
import { z } from "zod";
import type { TokenPayload } from "./auth-token";
import { activeProject, portalAllowed } from "./portal-access";
import { markets } from "./portal-pricing";
import { currentProductCost } from "./pricing-current-cost";
import { prisma } from "./prisma";

const schema = z.strictObject({
  productId: z.string().min(1).max(128),
  proposals: z.array(z.strictObject({
    market: z.string().refine(key => Object.hasOwn(markets, key)),
    version: z.string().regex(/^[a-f0-9]{64}$/)
  })).min(1).max(Object.keys(markets).length),
  decision: z.enum(["approved", "changes"]),
  comment: z.string().trim().max(1000).optional()
});

export function priceResponse(body: unknown) {
  const result = schema.safeParse(body);
  if (!result.success) return null;
  const { proposals, decision, comment } = result.data;
  if (new Set(proposals.map(p => p.market)).size !== proposals.length || (decision === "changes" && !comment)) return null;
  return result.data;
}

// O cliente responde à proposta salva. Nunca recalcular consultando canais externos aqui.
export async function proposalsFor(db: Prisma.TransactionClient, projectId: string, productReviewId?: string) {
  const approvals = await db.marketplacePriceApproval.findMany({
    where: { projectId, productReviewId, productReview: { projectId }, status: "approved",
      invalidatedAt: null, marketplace: { in: Object.keys(markets) } },
    select: { id: true, productReviewId: true, approvedPriceCents: true, marketplace: true,
      calculationSnapshot: true, updatedAt: true, inputHash: true,
      productReview: { select: { sku: true, cost: true, rawSpreadsheetData: true, relationType: true } } }
  });
  const parents = approvals.flatMap(a => a.productReview.sku ? [a.productReview.sku] : []);
  const children = parents.length ? await db.productReview.findMany({
    where: { projectId, relationType: "variation", parentSku: { in: parents } },
    select: { parentSku: true, sku: true, blingProductId: true }
  }) : [];
  const byParent = new Map<string, typeof children>();
  for (const child of children) {
    if (!child.parentSku) continue;
    const list = byParent.get(child.parentSku) ?? [];
    list.push(child);
    byParent.set(child.parentSku, list);
  }
  const family = (rows: {sku: string | null; blingProductId: string | null}[]) =>
    JSON.stringify(rows.map(r => JSON.stringify([r?.sku, r?.blingProductId])).sort());
  return approvals.flatMap(a => {
    let snapshot;
    try { snapshot = JSON.parse(a.calculationSnapshot); } catch { return []; }
    if (snapshot?.projectId !== projectId || snapshot.productReviewId !== a.productReviewId ||
        snapshot.marketplace !== a.marketplace || snapshot.approvedPriceCents !== a.approvedPriceCents ||
        a.approvedPriceCents <= 0) return [];
    const cost = currentProductCost(a.productReview, null);
    const variants = byParent.get(a.productReview.sku ?? "") ?? [];
    const current = a.productReview.relationType !== "variation" && cost !== null && cost > 0 &&
      Math.round(cost * 100) === snapshot.costCents &&
      family(variants) === family(Array.isArray(snapshot.variations) ? snapshot.variations : []);
    const version = createHash("sha256").update(JSON.stringify([a.id, a.updatedAt, a.inputHash, a.calculationSnapshot,
      a.productReview.sku])).digest("hex");
    return [{ ...a, snapshot, version, current, variantCount: variants.length }];
  });
}

export async function decidePrices(key: string, token: TokenPayload | null, body: unknown) {
  const response = priceResponse(body);
  if (!response) return 400;
  if (token?.scope !== "portal") return 403;
  try {
    return await prisma.$transaction(async tx => {
      const access = await tx.projectPortal.findFirst({ where: { key, project: activeProject },
        select: { projectId: true, revision: true, expiresAt: true, pricingFields: true, email: true } });
      if (!access || !portalAllowed(access, token) || !access.pricingFields.includes("price") ||
          !access.pricingFields.includes("price_review")) return 403;
      const rows = await proposalsFor(tx, access.projectId, response.productId);
      const selected = rows.filter(a => a.current && response.proposals.some(p =>
        p.market === a.marketplace && p.version === a.version));
      if (selected.length !== response.proposals.length) return 409;
      await tx.portalPriceDecision.createMany({ data: selected.map(a => ({
        approvalId: a.id, version: a.version, priceCents: a.approvedPriceCents, decision: response.decision,
        comment: response.decision === "changes" ? response.comment : null, actor: access.email || "Cliente"
      })) });
      return 200;
    }, { isolationLevel: "Serializable" });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && ["P2002","P2034","P2003"].includes(error.code)) return 409;
    throw error;
  }
}
