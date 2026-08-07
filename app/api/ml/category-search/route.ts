import { NextResponse } from "next/server";
import { searchMlCategorySuggestions } from "@/lib/ml-pricing-category";
import { getSessionUser, isCliente } from "@/lib/session";

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { ok: false, error: "Não autenticado." },
      { status: 401 }
    );
  }
  if (isCliente(user)) {
    return NextResponse.json(
      { ok: false, error: "Recurso indisponível para contas cliente." },
      { status: 403 }
    );
  }

  const body = await request.json().catch(() => null) as { query?: unknown } | null;
  const query = typeof body?.query === "string" ? body.query.trim() : "";
  if (!query) {
    return NextResponse.json(
      { ok: false, error: "Informe um termo de busca." },
      { status: 400 }
    );
  }

  const suggestions = await searchMlCategorySuggestions(query);
  return NextResponse.json({ ok: true, suggestions });
}
