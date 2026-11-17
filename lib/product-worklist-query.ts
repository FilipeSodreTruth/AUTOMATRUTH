import { Prisma } from "@prisma/client";

// Valores sempre vinculados como parametros; nenhuma SQL vem do projeto.
// As fotos sao unicas por produto/slot e a lista as apresenta pela ordem dos slots.
export function productWorklistQuery(projectId: string, ids: string[]) {
  return Prisma.sql`
    SELECT p.id, p.sku, p.gtin, p."parentSku", p."originalName", p."relationType",
      p."cloneParentData", p."shareParentDescription", p.status, p."useOwnImages",
      p."ownImages", p."manualPhotoUrl", p."confidenceLevel", p."scoreChosen",
      p."blingExportedAt", p."olistExportedAt", p."prohibitedMarketplaces", p."prohibitedReason",
      CASE WHEN pr.id IS NULL THEN NULL ELSE jsonb_build_object('imageSet',pr."imageSet",'owner',jsonb_build_object('clientAccountId',owner."clientAccountId")) END AS project,
      COALESCE(d.data, '[]'::jsonb) AS decisions,
      COALESCE(a.data, '[]'::jsonb) AS "aiGenerations",
      COALESCE(i.data, '[]'::jsonb) AS images,
      CASE WHEN cat.id IS NULL THEN NULL ELSE jsonb_build_object('id',cat.id,'name',cat.name) END AS category
    FROM "ProductReview" p
    LEFT JOIN "Project" pr ON pr.id=p."projectId"
    LEFT JOIN "User" owner ON owner.id=pr."ownerId"
    LEFT JOIN LATERAL (
      SELECT jsonb_build_array(jsonb_build_object('id',r.id,'decision',r.decision,'candidateId',r."candidateId",
        'candidate',CASE WHEN c.id IS NULL THEN NULL ELSE jsonb_build_object('id',c.id,'conflicts',c.conflicts,'warnings',c.warnings) END)) AS data
      FROM "ReviewDecision" r LEFT JOIN "MercadoLivreCandidate" c ON c.id=r."candidateId"
      WHERE r."productReviewId"=p.id ORDER BY r."createdAt" DESC LIMIT 1
    ) d ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_build_array(jsonb_build_object('id',g.id,'status',g.status,'titleSeo',g."titleSeo",'descriptionHtml',g."descriptionHtml")) AS data
      FROM "AiGeneration" g WHERE g."productReviewId"=p.id ORDER BY g."createdAt" DESC LIMIT 1
    ) a ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('slot',im.slot,'status',im.status,'publicUrl',im."publicUrl") ORDER BY im.slot) AS data
      FROM "ProductImage" im WHERE im."productReviewId"=p.id
    ) i ON true
    LEFT JOIN "ProductCategory" cat ON cat.id=p."categoryId"
    WHERE p."projectId"=${projectId} AND p.id=ANY(${ids}::text[])
  `;
}
