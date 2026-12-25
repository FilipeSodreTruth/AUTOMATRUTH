import ExcelJS from "exceljs";
import {
  addGuideSheet, addPricingSheet, buildMlSheetRow, buildShopeeSheetRow, buildTikTokSheetRow, ML_HIDDEN_COLUMNS, SHOPEE_BANNER,
  SHOPEE_HIDDEN_COLUMNS, TIKTOK_HIDDEN_COLUMNS
} from "@/lib/pricing-sheet";
import { latestResultsForMarketplace } from "@/lib/pricing-sheet-results";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

export const dynamic = "force-dynamic";

// Planilha unica com 3 abas (ML/Shopee/TikTok) com TODOS os produtos ja
// precificados do projeto naquele marketplace - o resultado mais recente de cada
// um, atravessando rodadas (ver latestResultPerProduct). Ate 2026-08-26 vinha so
// a ultima rodada, e reprecificar 2 produtos fazia os outros sumirem do arquivo.
// Os numeros continuam vindo prontos do banco, nunca recalculados por conta
// propria.
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response("Nao autenticado.", { status: 401 });
  if (isCliente(user)) return new Response("Recurso indisponível para contas cliente.", { status: 403 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) return new Response("Projeto nao encontrado.", { status: 404 });

  const [ml, shopee, tiktok] = await Promise.all(
    (["mercado_livre", "shopee", "tiktok"] as const).map(async (marketplace) =>
      latestResultsForMarketplace(id, marketplace)
    )
  );

  const workbook = new ExcelJS.Workbook();
  // O Excel recalcula tudo ao abrir: os valores gravados pelo JS sao so a primeira
  // pintura; o preco e manual e os resultados e sugestoes usam formulas.
  workbook.calcProperties.fullCalcOnLoad = true;
  addPricingSheet(workbook, "Mercado Livre", ml.map(buildMlSheetRow), undefined, ML_HIDDEN_COLUMNS);
  addPricingSheet(workbook, "Shopee", shopee.map(buildShopeeSheetRow), SHOPEE_BANNER, SHOPEE_HIDDEN_COLUMNS);
  addPricingSheet(workbook, "TikTok Shop", tiktok.map(buildTikTokSheetRow), undefined, TIKTOK_HIDDEN_COLUMNS);
  addGuideSheet(workbook);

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
