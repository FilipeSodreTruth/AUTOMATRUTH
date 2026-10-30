import { prisma } from "@/lib/prisma";
import { archiveImageRevision } from "@/lib/image-revisions";
import { REFERENCE_SLOTS } from "@/lib/image-roles";

type ReferenceSlot = (typeof REFERENCE_SLOTS)[number];
type CategoryPhotoInfo = { needsExtraPhotos: boolean; referencePhoto1Url: string | null; referencePhoto2Url: string | null };

// Upsert de UM slot de referencia (5 ou 6) com a URL de estilo informada - volta
// pra "queued" e limpa rejeicao/erro anteriores. Primitiva compartilhada: o fluxo
// de categoria (syncCategoryReferenceSlots, so quando as 2 fotos estao definidas)
// e o modo "foto manual" (cada slot independente) usam a MESMA funcao.
//
// "queued" (e nao "generating") porque quem gera 5/6 e o ROBO local, e ele
// precisa distinguir "esperando alguem pegar" de "um robo ja pegou". Com os dois
// no mesmo status, a linha recem-criada parecia reivindicada e nenhum robo podia
// pega-la; e a tela tinha que ADIVINHAR "na fila" por tempo decorrido. O robo
// troca pra "generating" ao reivindicar (POST /api/images/claim).
// Conta cliente NAO tem essa funcionalidade (decisao do dono, 2026-08-25). Motivo
// tecnico que fecha com a decisao: conta cliente nao roda robo local - o
// /api/images/pending responde 403 pra ela - e os slots 5/6 saem SO do robo desde
// que deixaram a chave paga. Criar a linha ali deixaria a galeria em "Na fila,
// aguardando o robô" pra sempre, sem ninguem pra pegar.
//
// ponytail: 1 SELECT por produto. Os chamadores em lote (import, assign-bulk) ja
// rodam 1 query por produto, entao nao muda a ordem de grandeza. Se virar
// gargalo, resolver por PROJETO no chamador em vez de por produto aqui.
async function isContaCliente(productId: string): Promise<boolean> {
  const product = await prisma.productReview.findUnique({
    where: { id: productId },
    select: { project: { select: { owner: { select: { clientAccountId: true } } } } }
  });
  return Boolean(product?.project?.owner?.clientAccountId);
}

// As duas fontes do slot gravam pelos MESMOS campos, sempre as duas juntas: uma
// recebe valor, a outra vai a null. E estrutural de proposito - se cada chamador
// zerasse a fonte concorrente por conta propria, bastaria um esquecer pra o slot
// ficar com foto de referencia E ideia, e a precedencia virar adivinhacao.
type ReferenceSource = { styleReferenceUrl: string; ideaBrief: null } | { styleReferenceUrl: null; ideaBrief: string };

async function upsertSlot(productId: string, slot: ReferenceSlot, source: ReferenceSource): Promise<void> {
  if (await isContaCliente(productId)) return;
  const label = slot === REFERENCE_SLOTS[0] ? "Referência 1" : "Referência 2";
  await prisma.$transaction(async tx => {
    const existing = await tx.productImage.findUnique({where:{productReviewId_slot:{productReviewId:productId,slot}}});
    if (existing) await archiveImageRevision(tx, existing);
    await tx.productImage.upsert({
      where: { productReviewId_slot: { productReviewId: productId, slot } },
      create: { productReviewId: productId, slot, label, status: "queued", ...source, rejectionReason: null, error: null },
      update: { status: "queued", ...source, publicUrl: null, correctionHistory: null, generationId: null, approvedByEmail: null, approvedAt: null, rejectionReason: null, error: null }
    });
  });
}

export async function upsertReferenceSlot(productId: string, slot: ReferenceSlot, url: string): Promise<void> {
  await upsertSlot(productId, slot, { styleReferenceUrl: url, ideaBrief: null });
}

// Grava uma IDEIA DE FOTO aceita no slot 5/6 (ver lib/foto-ideas.ts). Mesma
// primitiva da foto de referencia: volta o slot pra "queued" (quem gera e o robo
// local) e limpa rejeicao/erro anteriores.
export async function upsertIdeaSlot(productId: string, slot: ReferenceSlot, ideaBrief: string): Promise<void> {
  await upsertSlot(productId, slot, { styleReferenceUrl: null, ideaBrief });
}

// Remove UM slot de referencia (5 ou 6) - nunca deixa foto orfa/desatualizada
// parada la.
export async function clearReferenceSlot(productId: string, slot: ReferenceSlot): Promise<void> {
  await prisma.productImage.deleteMany({ where: { productReviewId: productId, slot } });
}

// Sincroniza os slots 5/6 (ProductImage) de UM produto com a categoria atual dele.
// Categoria com needsExtraPhotos e as 2 fotos configuradas: upsert dos 2 slots como
// "generating". Sem categoria, categoria sem needsExtraPhotos, ou faltando alguma
// das 2 fotos: remove os slots 5/6 existentes (nunca deixa foto de referencia
// desatualizada/orfa parada la).
// Reusado por: PATCH /api/products/[id]/category, classifyProductCategories
// (import), PATCH/DELETE /api/projects/[id]/categories/[categoryId] e o upload de
// foto da categoria - unico lugar que decide esse upsert/delete.
export async function syncCategoryReferenceSlots(productId: string, category: CategoryPhotoInfo | null): Promise<void> {
  if (category && category.needsExtraPhotos && category.referencePhoto1Url && category.referencePhoto2Url) {
    await upsertReferenceSlot(productId, REFERENCE_SLOTS[0], category.referencePhoto1Url);
    await upsertReferenceSlot(productId, REFERENCE_SLOTS[1], category.referencePhoto2Url);
    return;
  }
  await prisma.productImage.deleteMany({ where: { productReviewId: productId, slot: { in: [...REFERENCE_SLOTS] } } });
}
