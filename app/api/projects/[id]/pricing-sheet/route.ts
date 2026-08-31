import ExcelJS from "exceljs";
import {
  addPricingSheet, buildMlSheetRow, buildShopeeSheetRow, buildTikTokSheetRow, latestResultPerProduct
} from "@/lib/pricing-sheet";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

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
      latestResultPerProduct(
        await prisma.pricingProductResult.findMany({
          where: { pricingRun: { projectId: id, marketplace } },
          orderBy: { createdAt: "desc" },
          // Os 4 cenarios (Classico/Premium x frete gratis/pago) ja foram
          // cotados e salvos na geracao - e o que alimenta a lista suspensa da
          // coluna Cenario, sem nenhuma chamada nova ao ML.
          include: { scenarios: true },
          // Teto de seguranca: projeto com muitas reprecificacoes nao pode virar
          // uma leitura sem limite. 5000 resultados cobrem folgado o maior
          // projeto de hoje, e a deduplicacao por produto vem depois.
          take: 5000
        })
      )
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
