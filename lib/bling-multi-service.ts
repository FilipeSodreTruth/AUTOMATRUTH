import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { deriveMarketplaceApprovalSnapshot, type Marketplace } from "@/lib/marketplace-pricing";
import { multiAccess } from "@/lib/bling-multi-access";
import { applyChanges, inspect, type Destination } from "@/lib/bling-multi";

import { pendingPrice, priceChangeMessage, priceRequestSelect } from "./client-price-requests";
import { reviewAction, resolveAction, reviewInterruptedPlan } from "./bling-price-recovery";
import { blingPricePushLeaseCutoff, isBlingPricePushLeaseActive } from "./bling-price-lease";

const actions = z.discriminatedUnion("action", [
  reviewAction, resolveAction,
  z.strictObject({ action: z.literal("preview"), market: z.enum(["mercado_livre", "shopee", "tiktok"]), productId: z.string().min(1).max(128) }),
  z.strictObject({ action: z.literal("send"), planId: z.string().min(1).max(128), acknowledgeSync: z.literal(true).optional() })
]);

export class MultiError extends Error {
  constructor(message: string, readonly recoveryId?: string, readonly priceChange = false) { super(message); }
}

async function prepare(projectId: string, productId: string, marketplace: Marketplace) {
  const [product, approval, latest] = await Promise.all([
    prisma.productReview.findFirst({
      where: { id: productId, projectId, project: { erp: "bling", archivedAt: null, deletedAt: null } },
      select: { sku: true, blingProductId: true, relationType: true, status: true, originalName: true }
    }),
    prisma.marketplacePriceApproval.findUnique({
      where: { projectId_productReviewId_marketplace: { projectId, productReviewId: productId, marketplace } },
      include: { clientDecisions: priceRequestSelect.clientDecisions }
    }),
    prisma.pricingProductResult.findFirst({
      where: { productReviewId: productId, pricingRun: { projectId, marketplace } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], select: { id: true, status: true }
    })
  ]);
  if (!product?.sku?.trim() || product.relationType === "variation" || product.status === "prohibited") {
    throw new MultiError("Confira o produto-pai e seu SKU no projeto Bling.");
  }
  if (!approval?.pricingProductResultId || approval.status !== "approved" || approval.invalidatedAt ||
      latest?.id !== approval.pricingProductResultId || latest.status !== "ok") {
    throw new MultiError("Aprove a última precificação deste produto na aba da plataforma.");
  }
  if (pendingPrice(approval)) throw new MultiError(priceChangeMessage, undefined, true);
  // A conferência não invalida nem substitui aprovações.
  const snapshot = await deriveMarketplaceApprovalSnapshot({
    pricingProductResultId: approval.pricingProductResultId, pricingListingScenarioId: approval.pricingListingScenarioId,
    approvedPriceCents: approval.approvedPriceCents, mode: "revalidation",
    authorizeProject: project => project.id === projectId
  });
  if (snapshot.inputHash !== approval.inputHash || !snapshot.configurationMatches ||
      snapshot.marketplace !== marketplace || snapshot.productReviewId !== productId) {
    throw new MultiError("A aprovação está desatualizada. Confira custo e configuração da loja.");
  }
  if (!/^[1-9]\d*$/.test(snapshot.storeId)) throw new MultiError("Configure a loja na aba da plataforma.");
  const variants = await prisma.productReview.findMany({
    where: { projectId, relationType: "variation", parentSku: product.sku },
    select: { sku: true, blingProductId: true, status: true }, orderBy: { id: "asc" }
  });
  if (variants.some(v => v.status === "prohibited")) throw new MultiError("Confira as variações bloqueadas.");
  const members = [product, ...variants].map(v => ({ sku: v.sku?.trim() ?? "", id: v.blingProductId }));
  if (members.some(m => !m.sku) || new Set(members.map(m => m.sku)).size !== members.length ||
      await prisma.productReview.count({ where: { projectId, sku: { in: members.map(m => m.sku) } } }) !== members.length) {
    throw new MultiError("Confira SKUs ausentes ou repetidos no projeto.");
  }
  const dest: Destination = { project: projectId, market: marketplace, store: Number(snapshot.storeId), members };
  const changes = await inspect(dest, approval.approvedPriceCents);
  return { approvalId: approval.id, revision: approval.updatedAt, hash: snapshot.inputHash,
    source: snapshot.sourceHash, name: product.originalName, dest, changes };
}

const uncertain = "Envio sem confirmação. Confira preços e situação no Bling antes de qualquer nova tentativa.";

export async function multiAction(projectId: string, actorId: string, raw: unknown, admin = false) {
  const parsed = actions.safeParse(raw);
  if (!parsed.success) throw new MultiError("Seleção inválida.");
  const input = parsed.data;
  const access = multiAccess(projectId);
  if (access === "off" || ((input.action === "send" || input.action === "resolve") && access !== "write")) {
    throw new MultiError("Operação desabilitada para este projeto.");
  }
  if (input.action === "review" || input.action === "resolve") {
    return reviewInterruptedPlan(projectId, actorId, input, admin);
  }
  if (input.action === "preview") {
    const { productId, market: marketplace } = input;
    const open = await prisma.blingPricePlan.findFirst({
      where: { projectId, productId, marketplace, status: { in: ["processing", "uncertain"] } }
    });
    if (open) {
      if (open.actorId !== actorId && !admin) throw new MultiError("Peça ao operador do envio ou a um administrador para conferir a pendência.");
      if (open.status === "processing" && isBlingPricePushLeaseActive(open.updatedAt, new Date())) {
        throw new MultiError("Envio em andamento. Aguarde cinco minutos sem atividade antes de conferir.");
      }
      throw new MultiError(uncertain, open.id);
    }
    const plan = await prepare(projectId, productId, marketplace);
    const { name, dest, changes } = plan;
    const details = { name, store: dest.store, skus: dest.members.map(m => m.sku), changes };
    if (changes.every(c => c.before === c.after)) return { ...details, planId: null };
    const record = await prisma.blingPricePlan.create({ data: {
      projectId, actorId, productId, marketplace, snapshot: JSON.stringify(plan),
      expiresAt: new Date(Date.now() + 30 * 60_000)
    } });
    return { ...details, planId: record.id };
  }

  const where = { id: input.planId, actorId, projectId, status: "preview", expiresAt: { gt: new Date() } };
  const plan = await prisma.blingPricePlan.findFirst({ where });
  if (!plan) throw new MultiError("Prévia expirada ou já utilizada. Confira novamente.");
  if (plan.marketplace === "mercado_livre" && !input.acknowledgeSync) {
    throw new MultiError("Confirme o aviso de sincronização automática do Mercado Livre.");
  }
  // UPDATE condicional e índice parcial impedem duas confirmações da mesma família e loja.
  const claim = await prisma.blingPricePlan.updateMany({ where, data: { status: "processing" } });
  if (claim.count !== 1) throw new MultiError("Prévia já utilizada.");
  const processing = { id: plan.id, projectId, actorId, status: "processing" };
  const finish = (status: string) => prisma.blingPricePlan.updateMany({ where: processing, data: { status } });
  let writing = false;
  try {
    const current = await prepare(projectId, plan.productId, plan.marketplace as Marketplace);
    if (JSON.stringify(current) !== plan.snapshot || plan.expiresAt.getTime() <= Date.now()) {
      throw new MultiError("Os dados mudaram ou a prévia expirou. Confira novamente.");
    }
    const beforeWrite = async () => {
      const approval = await prisma.marketplacePriceApproval.findUnique({
        where: { id: current.approvalId }, select: { ...priceRequestSelect, updatedAt: true }
      });
      if (!approval || approval.updatedAt.getTime() !== current.revision.getTime()) {
        throw new MultiError("A proposta mudou. Confira novamente.");
      }
      if (pendingPrice(approval)) throw new MultiError(priceChangeMessage, undefined, true);
      // O último passo antes de cada escrita renova o bloqueio ou detecta uma reconciliação.
      const now = new Date();
      const lease = await prisma.blingPricePlan.updateMany({
        where: { ...processing, updatedAt: { gt: blingPricePushLeaseCutoff(now) } }, data: { updatedAt: now }
      });
      if (!lease.count) throw new MultiError("Envio encerrado. Confira novamente.");
      writing = true;
    };
    await applyChanges(current.dest, current.changes, beforeWrite);
    if (!(await finish("sent")).count) throw new MultiError("O envio já foi encerrado. Atualize o lote.");
    return { sent: true };
  } catch (error) {
    if (writing) {
      await finish("uncertain").catch(() => undefined);
      throw new MultiError(uncertain, plan.id);
    }
    await finish("invalid");
    throw error;
  }
}
