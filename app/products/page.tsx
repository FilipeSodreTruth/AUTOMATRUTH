import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Kicker } from "@/components/hud";
import { HelpLink } from "@/components/HelpLink";
import { ProductSheetEditor } from "@/components/ProductSheetEditor";
import { ProductsWorklist } from "@/components/products/ProductsWorklist";
import { WorklistHeader } from "@/components/products/WorklistHeader";
import { getCurrentProject } from "@/lib/project-context";
import { getProductQueue, getQueueCounts } from "@/lib/product-queue";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isAdmin } from "@/lib/session";
import { workflowStage } from "@/lib/workflow-stage";

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ f?: string; img?: string; view?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");

  const { f, img, view } = await searchParams;
  const admin = isAdmin(user);

  // Edicao em planilha: SO admin (operador cai na worklist).
  if (view === "sheet" && admin) {
    const products = await prisma.productReview.findMany({
      where: { projectId: project.id },
      orderBy: { createdAt: "desc" },
      include: { aiGenerations: { orderBy: { createdAt: "desc" as const }, take: 1 } }
    });
    return (
      <AppShell>
        <div className="mb-6">
          <Kicker>PRODUTOS</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Produtos</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Edição rápida em planilha (SKU, GTIN, marca, NCM, preço, estoque). Salva ao sair da célula.
          </p>
        </div>
        <ProductSheetEditor
          products={products.map((p) => ({
            id: p.id,
            title: p.aiGenerations?.[0]?.titleSeo || p.originalName,
            status: p.status,
            sku: p.sku ?? "",
            gtin: p.gtin ?? "",
            brand: p.brand ?? "",
            ncm: p.ncm ?? "",
            price: p.price != null ? String(p.price).replace(".", ",") : "",
            stock: p.stock != null ? String(p.stock) : ""
          }))}
        />
      </AppShell>
    );
  }

  const products = await getProductQueue(project.id);
  const { counts, firstPendingId } = await getQueueCounts(project.id);
  const stage = workflowStage(counts, { firstPendingId });

  return (
    <AppShell>
      <div className="mb-6 flex items-center gap-2">
        <div>
          <Kicker>PRODUTOS</Kicker>
          <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Produtos</h1>
        </div>
        <HelpLink section="revisar" />
      </div>
      <WorklistHeader stage={stage} isAdmin={admin} readyForAi={counts.readyForAi} photosToReview={counts.photosToReview} />
      <ProductsWorklist
        products={products}
        isAdmin={admin}
        initialFilter={f ?? "todos"}
        initialImgFilter={img ?? ""}
        projectId={project.id}
        blingTag={project.blingTag ?? ""}
        projectErp={project.erp as "bling" | "olist"}
      />
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
