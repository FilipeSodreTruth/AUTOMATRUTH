import { NextResponse } from "next/server";
import { getBlingConnectionStatus } from "@/lib/bling-client";
import { importBlingProducts } from "@/lib/bling-import";
import { accountIdForProject, checkImportAllowance, getAccountUsage } from "@/lib/client-account-db";
import { gateProjectMutation } from "@/lib/client-gate";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";
import { normalizeErp } from "@/lib/erp";

export const dynamic = "force-dynamic";

// Status da conexao Bling do projeto. Nao consulta a API do Bling (evita
// varrer o catalogo inteiro a cada visita da pagina) - so checagem de conexao.
export async function GET() {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const connection = await getBlingConnectionStatus(project.id);
  return NextResponse.json({ ok: true, connected: connection.connected });
}

// Importa TODOS os produtos do Bling do projeto para ProductReview (upsert por
// blingProductId/sku - ver lib/bling-import.ts).
export async function POST(request: Request) {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });
  if (normalizeErp(project.erp) !== "bling") {
    return NextResponse.json({ ok: false, error: "Este projeto nao e um projeto Bling." }, { status: 409 });
  }
  const connection = await getBlingConnectionStatus(project.id);
  if (!connection.connected) {
    return NextResponse.json({ ok: false, error: "Conecte o Bling antes de importar." }, { status: 409 });
  }

  const gate = await gateProjectMutation(project.id);
  if (gate) return gate;
  // O import do Bling nao sabe o total antes de varrer o catalogo: exigir ao
  // menos 1 cadastro disponivel impede comecar a importacao ja estourado.
  const allowance = await checkImportAllowance(project.id, 1);
  if (!allowance.allowed) return NextResponse.json({ ok: false, error: allowance.error }, { status: 403 });

  // O catalogo do Bling pode ser MUITO maior que o plano: passa o teto de
  // cadastros disponiveis para o import parar nele (projeto interno: sem teto).
  const accountId = await accountIdForProject(project.id);
  const usage = accountId ? await getAccountUsage(accountId) : null;

  const body = await request.json().catch(() => ({})) as { codes?: unknown };
  const codes = Array.isArray(body.codes)
    ? body.codes.filter((c): c is string => typeof c === "string")
    : undefined;

  try {
    const summary = await importBlingProducts(project.id, {
      maxNewProducts: usage ? usage.importAvailable : null,
      codes
    });
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Falha ao importar do Bling." }, { status: 500 });
  }
}
