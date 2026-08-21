// Apaga uma rodada de varredura. Existe porque teste gera rodada descartavel: sem
// isto a tela vira uma pilha de rodadas mortas e o operador nao acha a boa.
//
// So alcanca `market_scan`. Estudo de catalogo tem cadeia de evidencia e fluxo
// proprio de reabertura/conclusao - apagar por aqui contornaria essa trilha.

import { NextResponse } from "next/server";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";
import { SCAN_STUDY_TYPE } from "@/lib/opportunities/scan-constants";

export const dynamic = "force-dynamic";

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

export async function DELETE(_request: Request, context: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return jsonError("Nao autenticado.", 401);
  if (!isAdmin(user)) return jsonError("Apenas administradores podem apagar varreduras.", 403);
  const project = await getCurrentProject(user);
  if (!project) return jsonError("Selecione um projeto.", 400);

  const { id } = await context.params;
  // deleteMany com o studyType no WHERE: mesmo com id de estudo de catalogo, a
  // condicao nao casa e nada e apagado.
  const apagado = await prisma.sourcingBatch.deleteMany({
    where: { id, projectId: project.id, userId: user.id, studyType: SCAN_STUDY_TYPE }
  });
  if (apagado.count === 0) return jsonError("Varredura nao encontrada neste projeto.", 404);

  // Itens e comparaveis saem em cascata (onDelete: Cascade no schema).
  return NextResponse.json({ ok: true });
}
