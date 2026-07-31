// Gates de ESTADO da conta cliente. Em "grace" o cliente ainda loga, le e
// exporta - mas nao muta conteudo (importar, gerar, aprovar). Em "bloqueada"
// nem loga. Projetos internos (dono sem conta) passam direto.
import { NextResponse } from "next/server";
import { accountIdForProject, getAccountUsage } from "@/lib/client-account-db";

const RENEW_MSG = "Plano encerrado. Você ainda pode ver e exportar seus produtos; para importar, gerar ou aprovar, fale com a Truth Commerce e renove o plano.";

export async function gateProjectMutation(projectId: string | null | undefined): Promise<NextResponse | null> {
  if (!projectId) return null;
  const accountId = await accountIdForProject(projectId);
  if (!accountId) return null;
  const usage = await getAccountUsage(accountId);
  if (!usage || usage.state === "ativa") return null;
  return NextResponse.json({ ok: false, error: RENEW_MSG }, { status: 403 });
}

export async function loginBlockMessage(clientAccountId: string | null): Promise<string | null> {
  if (!clientAccountId) return null;
  const usage = await getAccountUsage(clientAccountId);
  if (!usage || usage.state !== "bloqueada") return null;
  return "Conta desativada: o plano encerrou. Fale com a Truth Commerce para renovar o acesso.";
}
