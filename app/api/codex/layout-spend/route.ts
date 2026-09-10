import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { parseLayoutSpend } from "@/lib/codex-layout-spend";

export const dynamic = "force-dynamic";

// Ingestao do consumo do agente de LAYOUT Nuvemshop. Quem chama e o
// envia-gasto.js rodando no PC de quem faz layout (repo
// robo-de-fotos-truthcommerce), ao abrir e ao fechar o agente pelo atalho.
//
// A maquina que envia nao tem cookie de sessao nem projeto no app, entao o token
// do robo de imagens (que exige projectId) nao serve - por isso a rota esta em
// PUBLIC_PATHS no middleware e cuida da propria porta de entrada.
//
// SEGREDO OPCIONAL - decisao explicita do dono (2026-09-09), nao descuido:
//
//   env definida  -> exige o header X-Gasto-Token igual a ela;
//   env ausente   -> aceita qualquer envio que passe na validacao de formato.
//
// O motivo e que o launcher do agente de layout vive num repositorio PUBLICO e
// se auto-atualiza em toda abertura: com segredo obrigatorio, alguem teria que
// visitar cada PC do time pra plantar o valor, e o segredo nao poderia vir do
// repo. Sem ele o launcher escreve o destino sozinho e ninguem toca em PC nenhum.
//
// O que se aceita em troca: quem descobrir a URL consegue inserir linha falsa
// nesta tabela. O dado e contador agregado de token, a tela e so de admin, e
// nada aqui alimenta decisao automatica. Pra fechar depois NAO precisa mexer em
// codigo: basta definir GASTO_LAYOUT_TOKEN no ambiente e a 2a linha do
// gasto-webhook.txt nas maquinas.
export async function POST(request: Request) {
  const segredo = process.env.GASTO_LAYOUT_TOKEN;
  if (segredo && request.headers.get("x-gasto-token") !== segredo) {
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

  // Auditoria da chamada inbound, como as demais integracoes. Volume baixo (duas
  // linhas por sessao de layout) - a WebhookLog ja e a maior tabela do banco.
  await prisma.webhookLog
    .create({
      data: {
        type: "codex_layout_spend",
        direction: "inbound",
        status: "ok",
        statusCode: 200,
        // "autenticado" registra se o envio veio com segredo conferido ou pela
        // porta aberta - sem isso nao da pra saber, olhando o log, se uma linha
        // estranha veio de maquina do time ou de fora.
        payload: JSON.stringify({
          autenticado: Boolean(segredo),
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
