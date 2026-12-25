import { categoryIdPattern, readMlCategoryBranch } from "@/lib/ml-category-tree";
import { CategoryLookupError } from "@/lib/ml-pricing-category";
import { getSessionUser, isCliente } from "@/lib/session";

export async function GET(request: Request) {
  const user = await getSessionUser();
  if (!user) return Response.json({ ok: false, error: "Entre novamente no AutomaTruth." }, { status: 401 });
  if (isCliente(user)) return Response.json({ ok: false, error: "Acesso restrito à equipe." }, { status: 403 });

  const parent = new URL(request.url).searchParams.get("parent");
  if (parent !== null && !categoryIdPattern.test(parent)) {
    return Response.json({ ok: false, error: "Categoria inválida." }, { status: 400 });
  }
  try {
    return Response.json(await readMlCategoryBranch(parent));
  } catch (e) {
    if (e instanceof CategoryLookupError) {
      return Response.json({ ok: false, error: e.message }, { status: e.status === 429 ? 429 : 502 });
    }
    return Response.json({ ok: false, error: "Não foi possível carregar as categorias. Tente novamente." }, { status: 503 });
  }
}
