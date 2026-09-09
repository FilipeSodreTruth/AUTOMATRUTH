import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseLayoutSpend } from "@/lib/codex-layout-spend";

export const dynamic = "force-dynamic";

// Ingestao do consumo do agente de LAYOUT Nuvemshop. Quem chama e o
// envia-gasto.js rodando no PC de quem faz layout (repo
// robo-de-fotos-truthcommerce), uma vez por dia na abertura do atalho.
//
// Auth propria, como as rotas de cron: a maquina que envia nao tem cookie de
// sessao e nao tem projeto no app, entao o token do robo de imagens (que exige
// projectId) nao serve. O segredo vai no header X-Gasto-Token e mora na 2a
// linha de ~/.codex/gasto-webhook.txt na maquina. Por isso a rota esta em
// PUBLIC_PATHS no middleware - sem essa excecao o envio nunca chega.
export async function POST(request: Request) {
  const segredo = process.env.GASTO_LAYOUT_TOKEN;
  // Sem segredo no ambiente nao ha como proteger a rota: recusa (mesmo criterio
  // do cron). Nunca aceitar "sem token configurado = liberado".
  if (!segredo) {
    return NextResponse.json(
      { ok: false, error: "GASTO_LAYOUT_TOKEN nao configurado no ambiente." },
      { status: 503 }
    );
  }
  if (request.headers.get("x-gasto-token") !== segredo) {
    return NextResponse.json({ ok: false, error: "Token de envio invalido." }, { status: 401 });
  }

  const body = await request.json().catch(() => null);
  const parsed = parseLayoutSpend(body);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: 400 });
  }
  const d = parsed.dados;

  // Upsert por (maquina, semana, loja): a maquina reenvia a MESMA semana todo dia
  // ate ela fechar, entao o envio de hoje substitui o de ontem em vez de somar.
  for (const l of d.lojas) {
    const dados = {
      usuario: d.usuario,
      conta: d.conta,
      semanaResetaEm: d.semanaResetaEm,
      usadoPercent: d.usadoPercent,
      janelaEstimada: d.janelaEstimada,
      tokensTotal: l.tokensTotal,
      tokensEntrada: l.tokensEntrada,
      tokensSaida: l.tokensSaida,
      tokensCache: l.tokensCache,
      sessoes: l.sessoes,
      turnos: l.turnos,
      inchadas: l.inchadas,
    };
    await prisma.codexLayoutSpend.upsert({
      where: {
        maquina_semanaInicio_loja: {
          maquina: d.maquina,
          semanaInicio: d.semanaInicio,
          loja: l.loja,
        },
      },
      create: { maquina: d.maquina, semanaInicio: d.semanaInicio, loja: l.loja, ...dados },
      update: dados,
    });
  }

  // Auditoria da chamada inbound, como as demais integracoes. Volume baixo (uma
  // linha por maquina por dia) - a WebhookLog ja e a maior tabela do banco.
  await prisma.webhookLog
    .create({
      data: {
        type: "codex_layout_spend",
        direction: "inbound",
        status: "ok",
        statusCode: 200,
        payload: JSON.stringify({
          maquina: d.maquina,
          conta: d.conta,
          semanaInicio: d.semanaInicio,
          lojas: d.lojas.length,
        }),
      },
    })
    .catch(() => {}); // auditoria nunca derruba a ingestao

  return NextResponse.json({ ok: true, maquina: d.maquina, lojas: d.lojas.length });
}
