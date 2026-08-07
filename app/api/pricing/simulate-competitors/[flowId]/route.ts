import { NextResponse } from "next/server";
import { getCapturedCompetitors } from "@/lib/ml-simulation-competitor-cache";
import { getSessionUser, isCliente } from "@/lib/session";

export async function GET(
  request: Request,
  context: { params: Promise<{ flowId: string }> }
) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Não autenticado." }, { status: 401 });
  if (isCliente(user)) return NextResponse.json({ ok: false, error: "Recurso indisponível para contas cliente." }, { status: 403 });

  const { flowId } = await context.params;
  const competitors = getCapturedCompetitors(flowId);

  if (competitors === null) {
    return NextResponse.json({ ok: true, ready: false });
  }
  return NextResponse.json({ ok: true, ready: true, competitors });
}
