import { NextResponse } from "next/server";
import { getBlingConnectionStatus } from "@/lib/bling-client";
import { importBlingProducts, listBlingProducts } from "@/lib/bling-import";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser } from "@/lib/session";
import { normalizeErp } from "@/lib/erp";

export const dynamic = "force-dynamic";

// Status da conexao Bling do projeto + quantos produtos existem la para importar.
export async function GET() {
  const user = await getSessionUser();
  const project = user ? await getCurrentProject(user) : null;
  if (!project) return NextResponse.json({ ok: false, error: "Selecione um projeto." }, { status: 400 });

  const connection = await getBlingConnectionStatus(project.id);
  if (!connection.connected) {
    return NextResponse.json({ ok: true, connected: false, count: 0 });
  }
  try {
    const products = await listBlingProducts(project.id);
    return NextResponse.json({ ok: true, connected: true, count: products.length });
  } catch (error) {
    return NextResponse.json({ ok: true, connected: true, count: null, error: error instanceof Error ? error.message : "Falha ao consultar o Bling." });
  }
}

// Importa TODOS os produtos do Bling do projeto para ProductReview (upsert por
// blingProductId/sku - ver lib/bling-import.ts).
export async function POST() {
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

  try {
    const summary = await importBlingProducts(project.id);
    return NextResponse.json({ ok: true, ...summary });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error instanceof Error ? error.message : "Falha ao importar do Bling." }, { status: 500 });
  }
}
