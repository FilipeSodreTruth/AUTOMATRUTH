import { productRequests } from "@/lib/client-price-requests";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Kicker } from "@/components/hud";
import { HelpLink } from "@/components/HelpLink";
import { ProductCatalogSpreadsheet } from "@/components/ProductCatalogSpreadsheet";
import { SheetToolbar } from "@/components/products/SheetToolbar";
import { ProductsWorklist } from "@/components/products/ProductsWorklist";
import { ProductsViewTabs } from "@/components/products/ProductsViewTabs";
import { readBlingAttributes } from "@/lib/bling-variation-attributes";
import { WorklistHeader } from "@/components/products/WorklistHeader";
import { PlanBanner } from "@/components/clientes/PlanBanner";
import { QuotaBlockedBanner } from "@/components/products/QuotaBlockedBanner";
import { getUsageForUser } from "@/lib/client-account-db";
import { fromJsonString } from "@/lib/json";
import { getCurrentProject } from "@/lib/project-context";
import { getProductWorklistData } from "@/lib/product-queue";
import { prisma } from "@/lib/prisma";
import { getProjectTeamName, getQuotaBlockedInProject } from "@/lib/quota-blocked";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";
import { workflowStage } from "@/lib/workflow-stage";
import { normalizeRelationType } from "@/lib/relation-type";

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ f?: string; img?: string; view?: string; category?: string; profile?: string }> }) {
  const { f, img, view, category, profile } = await searchParams;
  const profiling = profile === "1";
  const requestStart = profiling ? performance.now() : 0;
  const timings: Record<string, number> = {};
  const observe = profiling ? (phase: string, elapsedMs: number) => { timings[phase] = Math.round(elapsedMs); } : undefined;
  async function measured<T>(phase: string, task: () => Promise<T>): Promise<T> {
    if (!profiling) return task();
    const start = performance.now();
    try { return await task(); } finally { observe!(phase, performance.now() - start); }
  }
  const user = await measured("sessao", getSessionUser);
  if (!user) redirect("/login");
  const project = await measured("projeto", () => getCurrentProject(user));
  if (!project) redirect("/projects");

  const admin = isAdmin(user);
  const cliente = isCliente(user);
  // Edicao em planilha: qualquer papel interno (operador + admin), cliente nao.
  const canEditSheet = !cliente;

  // Edicao em planilha: operador + admin (cliente cai na worklist).
  if (view === "sheet" && canEditSheet) {
    const products = await prisma.productReview.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
      select: {
        id: true, originalName: true, status: true, sku: true, gtin: true,
        brand: true, ncm: true, price: true, stock: true, cost: true,
        rawSpreadsheetData: true, relationType: true, productType: true, parentSku: true,
        aiGenerations: { orderBy: { createdAt: "desc" as const }, take: 1, select: { titleSeo: true } }
      }
    });
    return (
      <AppShell role={user.role}>
        <div className="product-sheet-page">
        <div className="mb-6">
          <Kicker>PRODUTOS</Kicker>
          <h1 className="mt-1 text-2xl font-semibold" style={{ color: "var(--ink)" }}>Planilha de produtos</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Selecione, copie e cole blocos de células. Famílias agrupadas e produtos simples em uma seção própria.
          </p>
        </div>
        <ProductsViewTabs view="sheet" />
          <SheetToolbar isOlist={project.erp === "olist"} />
          <ProductCatalogSpreadsheet
            key={project.id}
            products={products.map((p) => {
              const sheet = fromJsonString<Record<string, unknown>>(p.rawSpreadsheetData, {});
              return {
                id: p.id,
                title: p.aiGenerations?.[0]?.titleSeo || p.originalName,
                originalName: p.originalName,
                blingAttributes: readBlingAttributes(p.rawSpreadsheetData),
                status: p.status,
                sku: p.sku ?? "",
                gtin: p.gtin ?? "",
                brand: p.brand ?? "",
                ncm: p.ncm ?? "",
                price: p.price != null ? String(p.price).replace(".", ",") : "",
                stock: p.stock != null ? String(p.stock) : "",
                cost: p.cost != null ? String(p.cost).replace(".", ",") : "",
                pesoLiquido: String(sheet.PesoLiquido ?? ""),
                pesoBruto: String(sheet.PesoBruto ?? ""),
                largura: String(sheet.Largura ?? ""),
                altura: String(sheet.Altura ?? ""),
                profundidade: String(sheet.Profundidade ?? ""),
                relationType: normalizeRelationType(p.relationType ?? p.productType) ?? "simple",
                parentSku: p.parentSku ?? ""
              };
            })}
          />
        </div>
      </AppShell>
    );
  }

  // A fila e os contadores compartilham a mesma leitura de produtos e estados.
  // As demais consultas continuam independentes, em paralelo.
  const [{ products, counts, firstPendingId }, usage, { count: quotaBlockedCount }, categories, requests] = await Promise.all([
    measured("dados_fila", () => getProductWorklistData(project.id, project.requiredPhotoCount, project.baseOnly, observe)),
    measured("uso", () => getUsageForUser(user)),
    measured("cota", () => getQuotaBlockedInProject(project.id)),
    measured("categorias", () => prisma.productCategory.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
      orderBy: { name: "asc" }
    })),
    cliente ? {} as Record<string, string[]> : productRequests(project.id)
  ]);
  // Variações que clonam o pai e cadastros antigos podem estar fora da fila.
  const inQueue = new Set(products.map(p => p.id));
  const missing = Object.keys(requests).filter(id => !inQueue.has(id));
  const extra = missing.length ? await prisma.productReview.findMany({
    where: { projectId: project.id, id: { in: missing } },
    select: { id: true, originalName: true, sku: true }
  }) : [];
  const stage = workflowStage(counts, { firstPendingId });
  // Depende do resultado acima - so roda quando ha produto bloqueado por cota.
  const quotaTeamName = quotaBlockedCount > 0 ? await measured("time_cota", () => getProjectTeamName(project.ownerId)) : null;

  const worklist = (
    <>
      <WorklistHeader stage={stage} canEditSheet={canEditSheet} readyForAi={counts.readyForAi} photosToReview={counts.photosToReview} />
      {extra.length > 0 && <div className="mb-3 grid gap-2 text-sm">
        {extra.map(p => <Link className="text-[var(--warn)] hover:underline" key={p.id} href={`/products/${p.id}`}>
          Ajuste do cliente · {p.originalName} {p.sku} · {requests[p.id]?.join(" · ")}
        </Link>)}
      </div>}
      <ProductsWorklist
        products={products}
        clientRequests={requests}
        isAdmin={admin}
        isCliente={cliente}
        initialFilter={f ?? "todos"}
        initialImgFilter={img ?? ""}
        initialCategoryFilter={category ?? "all"}
        projectId={project.id}
        requiredPhotoCount={project.requiredPhotoCount}
        baseOnly={project.baseOnly}
        blingTag={project.blingTag ?? ""}
        projectErp={project.erp as "bling" | "olist"}
        categories={categories}
      />
    </>
  );

  return (
    <AppShell role={user.role}>
      {usage && <PlanBanner usage={usage} />}
      <QuotaBlockedBanner count={quotaBlockedCount} teamName={quotaTeamName} />

      {/* Diagnostico opt-in: somente duracoes numericas, apos validar sessao e acesso. */}
      <div className="mb-6 flex items-center gap-2" data-products-load-timing={profiling ? JSON.stringify({ ...timings, dados_concluidos: Math.round(performance.now() - requestStart) }) : undefined}>
        <div>
          <Kicker>PRODUTOS</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Produtos</h1>
        </div>
        <HelpLink section="revisar" />
      </div>
      {canEditSheet ? <><ProductsViewTabs view="list" />{worklist}</> : worklist}
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
