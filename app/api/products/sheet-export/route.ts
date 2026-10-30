import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { productsToCsv } from "@/lib/sheet-csv";

export const dynamic = "force-dynamic";

// Baixa TODOS os produtos do projeto como CSV, nas colunas oficiais da importacao
// (pode ser editado e reimportado em /products?view=sheet). Operador + admin, nao cliente.
export async function GET() {
  const user = await getSessionUser();
  if (!user) return new Response("Nao autenticado.", { status: 401 });
  if (isCliente(user)) return new Response("Sem permissao.", { status: 403 });
  const project = await getCurrentProject(user);
  if (!project) return new Response("Selecione um projeto.", { status: 400 });

  const products = await prisma.productReview.findMany({
    where: { projectId: project.id },
    orderBy: { createdAt: "asc" },
    select: {
      rowId: true, blingProductId: true, parentSku: true,
      sku: true, originalName: true, ncm: true, price: true, stock: true, cost: true, gtin: true,
      brand: true, relationType: true, productType: true, rawSpreadsheetData: true
    }
  });

  const csv = productsToCsv(products);
  const stamp = new Date().toISOString().slice(0, 10);
  const safeName = project.name.replace(/[^a-zA-Z0-9-_]+/g, "-").slice(0, 40);
  // BOM (﻿) para o Excel abrir os acentos em UTF-8 corretamente.
  return new Response("﻿" + csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="produtos-${safeName}-${stamp}.csv"`
    }
  });
}
