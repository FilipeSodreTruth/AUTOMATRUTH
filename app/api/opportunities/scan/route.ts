// Cria uma rodada de VARREDURA DE MERCADO a partir de uma planilha com nome +
// custo. Fluxo separado do estudo de catalogo (studyType "catalog_opportunity"),
// que exige CSV + PDF, foto confirmada e perfil confirmado por produto.
//
// Por que dois fluxos e nao um: a cadeia de evidencia do estudo de 30 (hash de
// foto, hash de perfil, queries planejadas) e proposital e o relatorio depende
// dela. A varredura tem outro proposito - triagem em massa antes da compra - e
// outro insumo (nome e custo, so). Relaxar os pre-requisitos do estudo pra caber
// os dois enfraqueceria a garantia de quem ja depende dela.

import { NextResponse } from "next/server";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";
import { parseScanCsv } from "@/lib/opportunities/scan-csv";
import { SCAN_STUDY_TYPE } from "@/lib/opportunities/scan-constants";

export const dynamic = "force-dynamic";

const MAX_PRODUTOS = 300;

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return jsonError("Nao autenticado.", 401);
  if (!isAdmin(user)) return jsonError("Apenas administradores podem criar varreduras.", 403);
  const project = await getCurrentProject(user);
  if (!project) return jsonError("Selecione um projeto.", 400);

  const form = await request.formData().catch(() => null);
  const csv = form?.get("csv");
  if (!(csv instanceof File)) return jsonError("Envie o arquivo CSV com nome e custo.", 400);

  const { products, skipped } = parseScanCsv(await csv.text());
  if (!products.length) {
    return jsonError("Nenhuma linha valida no CSV. Ele precisa das colunas Nome e Custo.", 422);
  }
  if (products.length > MAX_PRODUTOS) {
    return jsonError(`A varredura aceita ate ${MAX_PRODUTOS} produtos por rodada (o CSV tem ${products.length}).`, 422);
  }

  const batch = await prisma.sourcingBatch.create({
    data: {
      projectId: project.id,
      userId: user.id,
      name: String(form?.get("name") || "").trim() || `Varredura ${new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}`,
      studyType: SCAN_STUDY_TYPE,
      status: "analyzing",
      targetCount: products.length,
      sourceFileName: csv.name,
      items: {
        create: products.map((produto) => ({
          inputName: produto.name,
          cost: produto.cost,
          sourceCode: produto.code || null,
          researchStatus: "pending"
        }))
      }
    },
    select: { id: true, name: true, targetCount: true }
  });

  return NextResponse.json({ ok: true, batchId: batch.id, importados: products.length, ignorados: skipped });
}
