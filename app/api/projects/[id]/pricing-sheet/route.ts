import ExcelJS from "exceljs";
import {
  addPricingSheet, buildMlSheetRow, buildShopeeSheetRow, buildTikTokSheetRow, latestResultPerProduct
} from "@/lib/pricing-sheet";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";
const HISTORY_PAGE_SIZE = 500;

export async function latestResultsForMarketplace(projectId: string, marketplace: string) {
  const selected = new Map<string, {
    id: string;
    productReviewId: string | null;
    sku: string | null;
    productName: string;
    suggestedPrice: number | null;
    createdAt: Date;
  }>();
  let cursor: string | undefined;

  // Percorre o historico em paginas leves, sem cenarios. Em memoria fica apenas
  // um id por produto; os cenarios completos sao carregados depois, somente para
  // os resultados efetivamente escolhidos.
  for (;;) {
    const page = await prisma.pricingProductResult.findMany({
      where: { pricingRun: { projectId, marketplace } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: HISTORY_PAGE_SIZE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        productReviewId: true,
        sku: true,
        productName: true,
        suggestedPrice: true,
        createdAt: true
      }
    });
    if (!page.length) break;
    for (const result of page) {
      const key = result.productReviewId || result.sku || result.productName;
      const current = selected.get(key);
      if (!current || (current.suggestedPrice == null && result.suggestedPrice != null)) {
        selected.set(key, result);
      }
    }
    if (page.length < HISTORY_PAGE_SIZE) break;
    cursor = page[page.length - 1].id;
  }

  const ids = [...selected.values()].map((result) => result.id);
  if (!ids.length) return [];
  return latestResultPerProduct(await prisma.pricingProductResult.findMany({
    where: { id: { in: ids } },
    include: { scenarios: true }
  }));
}

// Planilha unica com 3 abas (ML/Shopee/TikTok) com TODOS os produtos ja
// precificados do projeto naquele marketplace - o resultado mais recente de cada
// um, atravessando rodadas (ver latestResultPerProduct). Ate 2026-08-26 vinha so
// a ultima rodada, e reprecificar 2 produtos fazia os outros sumirem do arquivo.
// Os numeros continuam vindo prontos do banco, nunca recalculados por conta
// propria (ver docs/superpowers/specs/2026-08-17-planilha-precificacao-3-marketplaces-design.md).
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response("Nao autenticado.", { status: 401 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) return new Response("Projeto nao encontrado.", { status: 404 });

  const [ml, shopee, tiktok] = await Promise.all(
    (["mercado_livre", "shopee", "tiktok"] as const).map(async (marketplace) =>
      latestResultsForMarketplace(id, marketplace)
    )
  );

  const workbook = new ExcelJS.Workbook();
  addPricingSheet(workbook, "Mercado Livre", ml.map(buildMlSheetRow));
  addPricingSheet(workbook, "Shopee", shopee.map(buildShopeeSheetRow));
  addPricingSheet(workbook, "TikTok Shop", tiktok.map(buildTikTokSheetRow));

  const buffer = await workbook.xlsx.writeBuffer();
  const stamp = new Date().toISOString().slice(0, 10);
  const safeName = project.name.replace(/[^a-zA-Z0-9-_]+/g, "-").slice(0, 40);
  return new Response(buffer, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="precificacao-${safeName}-${stamp}.xlsx"`
    }
  });
}
