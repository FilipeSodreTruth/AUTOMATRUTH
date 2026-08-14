import { NextResponse } from "next/server";
import { assignBarcodeToProduct } from "@/lib/barcode-assignment";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

// Atribui codigo interno em massa a produtos SIMPLES e VARIACAO do projeto
// atual (cookie de projeto selecionado) que estao sem GTIN. Produto PAI fica
// de fora - ele nao e vendido diretamente, quem carrega GTIN de verdade e a
// variacao. `relationType: { not: "parent" }` sozinho excluiria tambem os
// produtos sem relationType definido (semantica de 3 valores do SQL: NULL
// nunca casa com "not"), por isso o OR com null - legado/nao classificado
// conta como "nao e pai" (mesmo padrao ja usado em lib/pricing-competitor-set.ts).
// Reaproveita assignBarcodeToProduct produto por produto - se o pool esgotar
// no meio do lote, para ali e devolve quantos ja foram atribuidos (nunca
// falha tudo por causa de um pool insuficiente pro total).
export async function POST() {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });
  if (isCliente(user)) {
    return NextResponse.json({ ok: false, error: "Clientes nao podem atribuir codigo interno." }, { status: 403 });
  }

  const project = await getCurrentProject(user);
  if (!project) return NextResponse.json({ ok: false, error: "Nenhum projeto selecionado." }, { status: 400 });

  const products = await prisma.productReview.findMany({
    where: {
      projectId: project.id,
      gtin: null,
      OR: [{ relationType: null }, { relationType: { not: "parent" } }]
    },
    select: { id: true, sku: true, projectId: true, rawSpreadsheetData: true },
    orderBy: { createdAt: "asc" }
  });

  let assigned = 0;
  let poolExhausted = false;
  for (const product of products) {
    const outcome = await assignBarcodeToProduct(product, project.name, user);
    if (outcome.kind === "assigned") {
      assigned++;
    } else if (outcome.kind === "empty") {
      poolExhausted = true;
      break;
    }
    // "race" (outro processo atribuiu o mesmo produto ao mesmo tempo): pula
    // pro proximo sem contar como atribuido nem interromper o lote.
  }

  return NextResponse.json({ ok: true, assigned, total: products.length, poolExhausted });
}
