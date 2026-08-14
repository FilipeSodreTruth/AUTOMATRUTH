import { NextResponse } from "next/server";
import { withdrawBarcodesForExternalUse } from "@/lib/barcode-assignment";
import { getSessionUser, isCliente } from "@/lib/session";

// Retira uma quantidade de codigos do pool interno pra uso em um projeto
// FORA do AutomaTruth - nome do projeto e texto livre, sem vinculo com
// Project nem ProductReview. Mesma regra de acesso da atribuicao por
// produto: qualquer conta interna pode, cliente nao pode.
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ ok: false, error: "Sessao expirada." }, { status: 401 });
  if (isCliente(user)) {
    return NextResponse.json({ ok: false, error: "Clientes nao podem retirar codigo de barra." }, { status: 403 });
  }

  const body = await request.json().catch(() => ({}));
  const projectName = String(body.projectName ?? "").trim();
  const quantity = Number(body.quantity);

  if (!projectName) {
    return NextResponse.json({ ok: false, error: "Informe o nome do projeto." }, { status: 400 });
  }
  if (!Number.isInteger(quantity) || quantity < 1) {
    return NextResponse.json({ ok: false, error: "Quantidade invalida." }, { status: 400 });
  }

  const { codes, requested, failed } = await withdrawBarcodesForExternalUse(quantity, projectName, user);

  // 200 mesmo com failed=true: codes/requested/poolExhausted continuam validos
  // e precisam chegar no operador - nao e estado de erro HTTP, e falha parcial
  // que a UI precisa mostrar (ver withdrawBarcodesForExternalUse).
  return NextResponse.json({ ok: true, codes, requested, poolExhausted: codes.length < requested, failed });
}
