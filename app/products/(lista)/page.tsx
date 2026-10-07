import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Kicker } from "@/components/hud";
import { HelpLink } from "@/components/HelpLink";
import Link from "next/link";
import { FileSpreadsheet, List } from "lucide-react";
import { ProductSheetEditor } from "@/components/ProductSheetEditor";
import { SheetToolbar } from "@/components/products/SheetToolbar";
import { ProductsWorklist } from "@/components/products/ProductsWorklist";
import { WorklistHeader } from "@/components/products/WorklistHeader";
import { PlanBanner } from "@/components/clientes/PlanBanner";
import { QuotaBlockedBanner } from "@/components/products/QuotaBlockedBanner";
import { getUsageForUser } from "@/lib/client-account-db";
import { fromJsonString } from "@/lib/json";
import { getCurrentProject } from "@/lib/project-context";
import { getProductQueue, getQueueCounts } from "@/lib/product-queue";
import { prisma } from "@/lib/prisma";
import { getProjectTeamName, getQuotaBlockedInProject } from "@/lib/quota-blocked";
import { getSessionUser, isAdmin, isCliente } from "@/lib/session";
import { workflowStage } from "@/lib/workflow-stage";
import { normalizeRelationType } from "@/lib/relation-type";

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ f?: string; img?: string; view?: string; category?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");

  const { f, img, view, category } = await searchParams;
  const admin = isAdmin(user);
  const cliente = isCliente(user);
  // Edicao em planilha: qualquer papel interno (operador + admin), cliente nao.
  const canEditSheet = !cliente;

  // Abas Lista | Planilha (planilha pra qualquer papel interno). Renderizada nos dois modos.
  const tabs = canEditSheet ? (
    <div className="mb-5 inline-flex rounded-lg border p-0.5" style={{ borderColor: "var(--line)" }}>
      <Link href="/products" className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium" style={view === "sheet" ? { color: "var(--muted)" } : { background: "var(--neon)", color: "var(--accent-ink)" }}>
        <List size={15} /> Lista
      </Link>
      <Link href="/products?view=sheet" className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium" style={view === "sheet" ? { background: "var(--neon)", color: "var(--accent-ink)" } : { color: "var(--muted)" }}>
        <FileSpreadsheet size={15} /> Planilha
      </Link>
    </div>
  ) : null;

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
        <div className="mb-6">
          <Kicker>PRODUTOS</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Produtos</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Edição rápida em planilha (SKU, GTIN, marca, NCM, preço, estoque, custo, peso, medidas, tipo de produto e SKU pai). Salva ao sair da célula. Exporte o CSV, edite no Excel/Sheets e re-suba para atualizar em massa.
          </p>
        </div>
        {tabs}
        <SheetToolbar />
        <ProductSheetEditor
          products={products.map((p) => {
            const sheet = fromJsonString<Record<string, unknown>>(p.rawSpreadsheetData, {});
            return {
              id: p.id,
              title: p.aiGenerations?.[0]?.titleSeo || p.originalName,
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
      </AppShell>
    );
  }

  // Cinco consultas independentes: em serie cada uma paga a ida e volta ate o
  // Supabase, uma depois da outra. Em paralelo a pagina espera so a mais lenta.
  const [products, { counts, firstPendingId }, usage, { count: quotaBlockedCount }, categories] = await Promise.all([
    getProductQueue(project.id),
    getQueueCounts(project.id, project.requiredPhotoCount, project.baseOnly),
    getUsageForUser(user),
    getQuotaBlockedInProject(project.id),
    prisma.productCategory.findMany({
      where: { projectId: project.id },
      select: { id: true, name: true },
      orderBy: { name: "asc" }
    })
  ]);
  const stage = workflowStage(counts, { firstPendingId });
  // Depende do resultado acima - so roda quando ha produto bloqueado por cota.
  const quotaTeamName = quotaBlockedCount > 0 ? await getProjectTeamName(project.ownerId) : null;

  return (
    <AppShell role={user.role}>
      {usage && <PlanBanner usage={usage} />}
      <QuotaBlockedBanner count={quotaBlockedCount} teamName={quotaTeamName} />

      <div className="mb-6 flex items-center gap-2">
        <div>
          <Kicker>PRODUTOS</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Produtos</h1>
        </div>
        <HelpLink section="revisar" />
      </div>
      {tabs}
      <WorklistHeader stage={stage} canEditSheet={canEditSheet} readyForAi={counts.readyForAi} photosToReview={counts.photosToReview} />
      <ProductsWorklist
        products={products}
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
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
