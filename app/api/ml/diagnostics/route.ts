import { NextResponse } from "next/server";
import { meliFetch } from "@/lib/meli-client";

export const dynamic = "force-dynamic";

// Bateria de testes dos endpoints do pipeline de busca, usando o token real.
// Uso: /api/ml/diagnostics?q=acabamento+de+ar+condicionado&gtin=7890000000000
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") || "acabamento de ar condicionado split";
  const gtin = searchParams.get("gtin") || undefined;

  const report: Record<string, unknown> = { query: q, gtin: gtin ?? null, executedAt: new Date().toISOString() };

  const discovery = await meliFetch("/sites/MLB/domain_discovery/search", { query: { q, limit: 3 } });
  const discoveryList = Array.isArray(discovery.body) ? discovery.body : [];
  report.domainDiscovery = {
    httpStatus: discovery.status,
    categories: discoveryList.map((item: any) => ({
      category_id: item.category_id,
      category_name: item.category_name,
      domain_id: item.domain_id
    }))
  };
  const categoryId = discoveryList[0]?.category_id as string | undefined;

  const catalogByName = await meliFetch("/products/search", { query: { status: "active", site_id: "MLB", q } });
  report.catalogSearchByName = summarizeResults(catalogByName, (item) => item.name);

  if (gtin) {
    const catalogByGtin = await meliFetch("/products/search", { query: { status: "active", site_id: "MLB", product_identifier: gtin } });
    report.catalogSearchByGtin = summarizeResults(catalogByGtin, (item) => item.name);
  }

  const siteSearch = await meliFetch("/sites/MLB/search", { query: { q, limit: 5 } });
  report.siteSearch = summarizeResults(siteSearch, (item) => item.title);

  if (categoryId) {
    const siteSearchWithCategory = await meliFetch("/sites/MLB/search", { query: { q, category: categoryId, limit: 5 } });
    report.siteSearchWithCategory = { categoryUsed: categoryId, ...summarizeResults(siteSearchWithCategory, (item) => item.title) };
  }

  const firstCatalogId = (catalogByName.body as any)?.results?.[0]?.id;
  if (firstCatalogId) {
    const catalogItems = await meliFetch(`/products/${firstCatalogId}/items`, { query: { limit: 5 } });
    report.catalogProductItems = {
      catalogProductId: firstCatalogId,
      ...summarizeResults(catalogItems, (item) => `R$ ${item.price} | seller ${item.seller_id}`)
    };
  } else {
    report.catalogProductItems = { skipped: "Nenhum produto de catalogo encontrado na busca por nome." };
  }

  report.verdict = buildVerdict(report);
  return NextResponse.json(report, { status: 200 });
}

function summarizeResults(response: { ok: boolean; status: number; body: any }, label: (item: any) => string) {
  const results = Array.isArray(response.body?.results) ? response.body.results : [];
  return {
    httpStatus: response.status,
    ok: response.ok,
    count: results.length,
    samples: results.slice(0, 5).map((item: any) => label(item)).filter(Boolean),
    error: response.ok ? undefined : response.body?.message || response.body?.error
  };
}

function buildVerdict(report: Record<string, any>) {
  const verdict: string[] = [];
  const site = report.siteSearch;
  const siteCat = report.siteSearchWithCategory;
  if (site?.ok && site.count > 0) {
    verdict.push("OK: /sites/MLB/search funciona com este token — estrategia (c) do pipeline e viavel.");
  } else {
    verdict.push(`FALHA: /sites/MLB/search retornou HTTP ${site?.httpStatus} — usar catalogo + extensao como fonte de anuncios.`);
  }
  if (siteCat?.ok && siteCat.count > 0) {
    verdict.push("OK: busca com filtro de categoria funciona.");
  }
  const items = report.catalogProductItems;
  if (items?.ok && items.count > 0) {
    verdict.push("OK: /products/{id}/items (concorrentes do catalogo) funciona autenticado.");
  } else if (items?.httpStatus) {
    verdict.push(`ATENCAO: /products/{id}/items retornou HTTP ${items.httpStatus}.`);
  }
  return verdict;
}
