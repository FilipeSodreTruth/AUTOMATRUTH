// Proximo produto da varredura pra extensao trabalhar. Mesmo padrao do robo de
// imagens: o servidor manda a fila, o agente local executa. A extensao nao
// escolhe nada - so abre a busca que recebeu e devolve os cards.
//
// O claim usa os campos de lease que ja existem no SourcingItem
// (researchLeaseGeneration / researchLeaseStartedAt): item reivindicado ha pouco
// nao volta na fila, e lease velho volta sozinho quando a aba morre no meio.

import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { verifyToken } from "@/lib/auth-token";
import { suggestMlCategory } from "@/lib/opportunities/scan-category";
import { termoDeBusca } from "@/lib/opportunities/scan-termo";
import { SCAN_STUDY_TYPE } from "@/lib/opportunities/scan-constants";

export const dynamic = "force-dynamic";

// Lease curto: a captura de UMA busca leva segundos. 5 min cobre aba lenta sem
// prender o item quando o navegador fecha no meio.
const LEASE_MS = 5 * 60 * 1000;

function jsonError(error: string, status: number) {
  return NextResponse.json({ ok: false, error }, { status });
}

// Autenticacao por TOKEN do robo (mesmo de /api/images/robot-token): esta rota e
// chamada pelo robô de varredura, que roda no PC do operador e nao tem cookie de
// sessao. O projeto vem do proprio token, nao do contexto da requisicao.
async function projetoDoToken(request: Request) {
  const token = new URL(request.url).searchParams.get("token") || "";
  const payload = await verifyToken(token);
  if (payload?.scope !== "robot" || !payload.projectId) return null;
  return String(payload.projectId);
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const projectId = await projetoDoToken(request);
  if (!projectId) return jsonError("Token do robo invalido ou expirado.", 401);

  const { id } = await context.params;
  const batch = await prisma.sourcingBatch.findFirst({
    where: { id, projectId, studyType: SCAN_STUDY_TYPE },
    select: { id: true }
  });
  if (!batch) return jsonError("Varredura nao encontrada neste projeto.", 404);

  const limite = new Date(Date.now() - LEASE_MS);
  const estadosNaFila = ["pending", "retryable", "running"];
  const elegivel = {
    batchId: batch.id,
    researchStatus: { in: estadosNaFila },
    OR: [{ researchLeaseStartedAt: null }, { researchLeaseStartedAt: { lt: limite } }]
  };
  const pendente = await prisma.sourcingItem.findFirst({
    where: elegivel,
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, inputName: true, categoryId: true, researchLeaseGeneration: true }
  });

  const restantes = await prisma.sourcingItem.count({
    where: { batchId: batch.id, researchStatus: { in: estadosNaFila } }
  });

  if (!pendente) return NextResponse.json({ ok: true, done: restantes === 0, retry: restantes > 0, restantes });

  // Claim otimista: so leva o item quem casar com a geracao lida acima. Duas abas
  // rodando ao mesmo tempo nao pegam o mesmo produto.
  const claim = await prisma.sourcingItem.updateMany({
    where: { ...elegivel, id: pendente.id, researchLeaseGeneration: pendente.researchLeaseGeneration },
    data: {
      researchLeaseGeneration: { increment: 1 },
      researchLeaseStartedAt: new Date(),
      researchStatus: "running"
    }
  });
  if (claim.count === 0) return NextResponse.json({ ok: true, retry: true, restantes });

  // Categoria: precisa dela pra estimar o frete depois. Resolvida sob demanda, na
  // primeira vez que o item e reivindicado - na importacao seriam 100 chamadas
  // numa requisicao so.
  let categoryId = pendente.categoryId;
  if (!categoryId) {
    const sugerida = await suggestMlCategory(pendente.inputName);
    if (sugerida) {
      categoryId = sugerida.categoryId;
      await prisma.sourcingItem.update({
        where: { id: pendente.id },
        data: { categoryId: sugerida.categoryId, categoryStatus: "suggested" }
      });
    }
  }

  return NextResponse.json({
    ok: true,
    done: false,
    restantes,
    item: {
      id: pendente.id,
      nome: pendente.inputName,
      categoryId,
      researchLeaseGeneration: pendente.researchLeaseGeneration + 1,
      // O robô monta a URL com `urlDeBusca`, que TIRA a grade de fornecedor do
      // termo ("10-12-14"). Aqui devolvemos o termo limpo so para a tela mostrar
      // o que foi realmente buscado.
      queryText: termoDeBusca(pendente.inputName)
    }
  });
}
