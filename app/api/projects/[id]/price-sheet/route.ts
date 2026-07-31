import { fromJsonString } from "@/lib/json";
import { ensureProjectAccess } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

function csvCell(value: unknown): string {
  if (value == null) return "";
  const text = typeof value === "number" ? value.toFixed(2).replace(".", ",") : String(value);
  if (/[;"\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

const ML_COLUMNS = ["Preço ML", "Preço médio mercado", "Custo de envio ML", "Comissão ML %"];

// Planilha base do projeto (colunas da curadoria) + colunas de precificacao ML.
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response("Nao autenticado.", { status: 401 });

  const { id } = await context.params;
  const project = await prisma.project.findUnique({ where: { id } });
  if (!project || !(await ensureProjectAccess(user, project))) return new Response("Projeto nao encontrado.", { status: 404 });

  const products = await prisma.productReview.findMany({
    where: { projectId: id, relationType: { not: "variation" } },
    orderBy: { createdAt: "asc" }
  });

  // Colunas base = uniao das chaves do rawSpreadsheetData (preservando a ordem da
  // 1a linha que tiver). Fallback minimo se nao houver raw.
  const rawByProduct = products.map((product) => fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {}));
  const baseColumns: string[] = [];
  for (const raw of rawByProduct) {
    for (const key of Object.keys(raw)) if (!baseColumns.includes(key)) baseColumns.push(key);
  }
  if (!baseColumns.length) baseColumns.push("Nome do Produto", "Código SKU", "Custo");

  const header = [...baseColumns, ...ML_COLUMNS];
  const rows = products.map((product, index) => {
    const raw = rawByProduct[index];
    const base = baseColumns.map((col) => raw[col] ?? "");
    return [
      ...base,
      product.mlSuggestedPrice ?? "",
      product.mlCompetitorAverage ?? "",
      product.mlShippingCost ?? "",
      product.mlFeePercent ?? ""
    ];
  });

  const lines = [header, ...rows].map((row) => row.map(csvCell).join(";"));
  const csv = `﻿${lines.join("\n")}`;
  const stamp = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="precos-ml-${stamp}.csv"`
    }
  });
}
