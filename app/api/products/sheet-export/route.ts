import { buildOlistCsv } from "@/lib/olist-csv";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { productsToCsv } from "@/lib/sheet-csv";

import type { Project } from "@prisma/client";

export const dynamic = "force-dynamic";

// Baixa todos os produtos do projeto. Operador e admin.
export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Nao autenticado.", { status: 401 });
  if (isCliente(user)) return new Response("Sem permissao.", { status: 403 });
  const project = await getCurrentProject(user);
  if (!project) return new Response("Selecione um projeto.", { status: 400 });

  if (project.erp === "olist" && new URL(request.url).searchParams.get("format") !== "interno") {
    return olistResponse(project);
  }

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

const olistInclude = {
  aiGenerations: { orderBy: { createdAt: "desc" as const }, take: 1 },
  images: true,
  project: { select: { imageSet: true, owner: { select: { clientAccountId: true } } } }
};

async function olistResponse(project: Project, ids?: string[]) {
  const selected = await prisma.productReview.findMany({
    where: { projectId: project.id, ...(ids ? { id: { in: ids } } : {}) },
    orderBy: { createdAt: "asc" },
    include: olistInclude
  });
  if (ids && !selected.length) return new Response("Nenhum produto válido na seleção.", { status: 400 });

  const parentSkus = ids
    ? selected.flatMap((product) => product.relationType === "parent" && product.sku ? [product.sku] : [])
    : [];
  const children = parentSkus.length ? await prisma.productReview.findMany({
    where: {
      projectId: project.id,
      relationType: "variation",
      parentSku: { in: parentSkus },
      id: { notIn: ids }
    },
    orderBy: { createdAt: "asc" },
    include: olistInclude
  }) : [];

  const csv = buildOlistCsv([...selected, ...children]);
  const stamp = new Date().toISOString().slice(0, 10);
  const safeName = project.name.replace(/[^a-zA-Z0-9-_]+/g, "-").slice(0, 40);
  return new Response(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="olist-${safeName}-${stamp}.csv"`
    }
  });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return new Response("Nao autenticado.", { status: 401 });
  const project = await getCurrentProject(user);
  if (!project || project.erp !== "olist") return new Response("Selecione um projeto Olist.", { status: 400 });

  const body = await request.json().catch(() => null);
  const ids = Array.isArray(body?.ids)
    ? [...new Set<string>(body.ids.filter((id: unknown) => typeof id === "string" && id.trim()))]
    : [];
  if (!ids.length) return new Response("Selecione ao menos um produto para baixar a planilha.", { status: 400 });
  return olistResponse(project, ids);
}
