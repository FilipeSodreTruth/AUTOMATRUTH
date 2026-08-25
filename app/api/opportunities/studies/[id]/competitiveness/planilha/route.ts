// Baixa a rodada inteira em CSV, montada do veredito JA GRAVADO - nenhuma cotacao
// acontece aqui, o download e instantaneo. Mesmo gate da rota de competitividade:
// interno com acesso ao projeto, e a rodada e do PROJETO, nao de quem importou.

import { prisma } from "@/lib/prisma";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isCliente } from "@/lib/session";
import { vereditoParaCsv, type VereditoGravado } from "@/lib/opportunities/scan-export-csv";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response("Nao autenticado.", { status: 401 });
  if (isCliente(user)) return new Response("Sem permissao.", { status: 403 });
  const project = await getCurrentProject(user);
  if (!project) return new Response("Selecione um projeto.", { status: 400 });

  const { id } = await context.params;
  const batch = await prisma.sourcingBatch.findFirst({
    where: { id, projectId: project.id, studyType: { in: ["catalog_opportunity", "market_scan"] } },
    select: { name: true, competitivenessJson: true }
  });
  if (!batch) return new Response("Rodada nao encontrada neste projeto.", { status: 404 });
  if (!batch.competitivenessJson) {
    return new Response("Esta rodada ainda nao tem veredito calculado.", { status: 409 });
  }

  let dados: VereditoGravado;
  try {
    dados = JSON.parse(batch.competitivenessJson) as VereditoGravado;
  } catch {
    return new Response("Veredito gravado ilegivel - recalcule a rodada.", { status: 422 });
  }

  const csv = vereditoParaCsv(dados);
  const stamp = new Date().toISOString().slice(0, 10);
  const safeName = batch.name.replace(/[^a-zA-Z0-9-_]+/g, "-").slice(0, 40);
  // BOM (﻿) para o Excel abrir os acentos em UTF-8 corretamente.
  return new Response("﻿" + csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="varredura-${safeName}-${stamp}.csv"`
    }
  });
}
