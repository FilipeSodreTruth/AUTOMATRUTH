import ExcelJS from "exceljs";
import { addPricingSheet, buildMlSheetRow, buildShopeeSheetRow, buildTikTokSheetRow } from "@/lib/pricing-sheet";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

// Planilha unica com 3 abas (ML/Shopee/TikTok), sempre a partir da rodada
// (PricingRun) mais recente do projeto por marketplace - mesma fonte que
// app/precificacao/page.tsx usa pra tela, nunca recalculada por conta propria
// (ver docs/superpowers/specs/2026-08-17-planilha-precificacao-3-marketplaces-design.md).
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response("Nao autenticado.", { status: 401 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) return new Response("Projeto nao encontrado.", { status: 404 });

  const [mlRun, shopeeRun, tiktokRun] = await Promise.all(
    (["mercado_livre", "shopee", "tiktok"] as const).map((marketplace) =>
      prisma.pricingRun.findFirst({
        where: { projectId: id, marketplace },
        orderBy: { createdAt: "desc" },
        include: { results: true }
      })
    )
  );

  const workbook = new ExcelJS.Workbook();
  addPricingSheet(workbook, "Mercado Livre", (mlRun?.results ?? []).map(buildMlSheetRow));
  addPricingSheet(workbook, "Shopee", (shopeeRun?.results ?? []).map(buildShopeeSheetRow));
  addPricingSheet(workbook, "TikTok Shop", (tiktokRun?.results ?? []).map(buildTikTokSheetRow));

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
