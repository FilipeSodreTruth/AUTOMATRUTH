import { NextResponse } from "next/server";
import { CategoryLookupError, lookupCategoryCode, searchMlCategorySuggestions } from "@/lib/ml-pricing-category";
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

  const body = await request.json().catch(() => null) as { query?: unknown; byCode?: boolean } | null;
  const query = typeof body?.query === "string" ? body.query.trim() : "";
  if (!query) {
    return NextResponse.json(
      { ok: false, error: "Informe um termo de busca." },
      { status: 400 }
    );
  }

  const byCode = body?.byCode === true && /^MLB\d{1,12}$/i.test(query);
  try {
    const suggestions = byCode
      ? await lookupCategoryCode(query.toUpperCase())
      : await searchMlCategorySuggestions(query, 3, true);
    return NextResponse.json({ ok: true, suggestions });
  } catch (e) {
    if (byCode && e instanceof CategoryLookupError && e.status === 404) {
      return NextResponse.json({ ok: true, suggestions: [] });
    }
    const error = e instanceof CategoryLookupError ? e.message :
      "Serviço de categorias indisponível. Confira a conexão com o Mercado Livre e tente novamente.";
    return NextResponse.json({ ok: false, error }, { status: e instanceof CategoryLookupError ? 502 : 503 });
  }
}
