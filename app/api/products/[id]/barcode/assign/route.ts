import { NextResponse } from "next/server";
import { ensureProjectAccess } from "@/lib/project-context";
import { fromJsonString, toJsonString } from "@/lib/json";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";

type AssignOutcome =
  | { kind: "assigned"; code: string }
  | { kind: "empty" }
  | { kind: "race" };

// Atribui manualmente o proximo codigo de barra disponivel do pool interno a
// um produto sem GTIN. Permanente: o codigo NUNCA volta pro pool, mesmo que o
// GTIN do produto seja trocado depois por um valor real do fornecedor -
// EXCETO no caso de corrida tecnica abaixo, onde o codigo nunca chegou a ser
// gravado de verdade em nenhum produto.
export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });
  if (isCliente(user)) {
    return NextResponse.json({ ok: false, error: "Clientes nao podem atribuir codigo interno." }, { status: 403 });
  }

  const product = await prisma.productReview.findUnique({ where: { id } });
  if (!product) return NextResponse.json({ ok: false, error: "Produto nao encontrado." }, { status: 404 });

  let project: { id: string; name: string; ownerId: string } | null = null;
  if (product.projectId) {
    project = await prisma.project.findUnique({ where: { id: product.projectId } });
    if (project && !(await ensureProjectAccess(user, project))) {
      return NextResponse.json({ ok: false, error: "Sem acesso a este projeto." }, { status: 403 });
    }
  }

  if (product.gtin) {
    return NextResponse.json({ ok: false, error: "Produto ja tem GTIN preenchido." }, { status: 400 });
  }

  const sheet = fromJsonString<Record<string, unknown>>(product.rawSpreadsheetData, {});

  const outcome: AssignOutcome = await prisma.$transaction(async (database) => {
    // Compare-and-swap: findFirst + updateMany condicional no status. Se dois
    // operadores clicarem ao mesmo tempo, o updateMany do segundo casa 0 linhas
    // (o Postgres re-avalia o WHERE apos esperar o lock do primeiro) e o loop
    // tenta o proximo codigo disponivel - nunca os dois saem com o mesmo codigo.
    for (let attempt = 0; attempt < 5; attempt++) {
      const next = await database.barcodePoolCode.findFirst({
        where: { status: "available" },
        orderBy: { importedAt: "asc" }
      });
      if (!next) return { kind: "empty" };

      const result = await database.barcodePoolCode.updateMany({
        where: { id: next.id, status: "available" },
        data: {
          status: "assigned",
          assignedAt: new Date(),
          assignedProductReviewId: product.id,
          assignedProductSku: product.sku,
          assignedProjectId: product.projectId,
          assignedProjectName: project?.name ?? null,
          assignedByUserId: user.id,
          assignedByUserEmail: user.email
        }
      });
      if (result.count !== 1) continue;

      // Grava o GTIN so se o produto continuar sem GTIN neste instante - cobre
      // a corrida de duas requisicoes concorrentes pro MESMO produto (cada uma
      // ja passou pela checagem de product.gtin ANTES da transacao comecar).
      const productUpdate = await database.productReview.updateMany({
        where: { id: product.id, gtin: null },
        data: { gtin: next.code, rawSpreadsheetData: toJsonString({ ...sheet, GTIN: next.code }) }
      });
      if (productUpdate.count === 1) {
        return { kind: "assigned", code: next.code as string };
      }

      // Perdeu a corrida: outra requisicao gravou o GTIN entre a atribuicao
      // do codigo e esta gravacao. O codigo nunca foi usado de verdade -
      // devolve pro pool (unico caso em que isso e permitido).
      await database.barcodePoolCode.update({
        where: { id: next.id },
        data: {
          status: "available",
          assignedAt: null,
          assignedProductReviewId: null,
          assignedProductSku: null,
          assignedProjectId: null,
          assignedProjectName: null,
          assignedByUserId: null,
          assignedByUserEmail: null
        }
      });
      return { kind: "race" };
    }
    return { kind: "empty" };
  });

  if (outcome.kind === "empty") {
    return NextResponse.json({ ok: false, error: "Sem codigos disponiveis no banco. Avise o admin." }, { status: 409 });
  }
  if (outcome.kind === "race") {
    return NextResponse.json({ ok: false, error: "Produto ja recebeu GTIN em outra requisicao. Recarregue a pagina." }, { status: 409 });
  }

  return NextResponse.json({ ok: true, code: outcome.code });
}
