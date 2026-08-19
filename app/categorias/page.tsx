import { AppShell } from "@/components/AppShell";
import { CategoriesPanel } from "@/components/CategoriesPanel";
import { Kicker, Panel } from "@/components/hud";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser, isCliente } from "@/lib/session";
import { redirect } from "next/navigation";
import { CATEGORY_REFERENCE_PHOTOS_ENABLED } from "@/lib/feature-flags";

export default async function CategoriasPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (isCliente(user)) redirect("/dashboard");
  if (!CATEGORY_REFERENCE_PHOTOS_ENABLED) redirect("/dashboard");
  const currentProject = await getCurrentProject(user);

  const categories = currentProject
    ? await prisma.productCategory.findMany({
        where: { projectId: currentProject.id },
        select: { id: true, name: true, needsExtraPhotos: true, referencePhoto1Url: true, referencePhoto2Url: true, _count: { select: { products: true } } },
        orderBy: { name: "asc" }
      })
    : [];

  const products = currentProject
    ? await prisma.productReview.findMany({
        where: { projectId: currentProject.id },
        select: { id: true, originalName: true, categoryId: true },
        orderBy: { originalName: "asc" }
      })
    : [];

  return (
    <AppShell role={user.role}>
      <Kicker>CATEGORIAS</Kicker>
      <h1 className="mt-1 font-serif text-3xl" style={{ color: "var(--ink)" }}>Categorias e fotos de referência</h1>
      <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
        A IA classifica os produtos em categoria na importação. Aqui você ajusta o nome, define as 2 fotos de
        referência de cada uma (usadas nas imagens extras de todos os produtos dela) e marca as que não precisam.
      </p>
      {currentProject ? (
        <div className="mt-6">
          <CategoriesPanel
            projectId={currentProject.id}
            initialCategories={categories.map((c) => ({
              id: c.id, name: c.name, needsExtraPhotos: c.needsExtraPhotos,
              referencePhoto1Url: c.referencePhoto1Url, referencePhoto2Url: c.referencePhoto2Url,
              productCount: c._count.products
            }))}
            products={products.map((p) => ({ id: p.id, name: p.originalName, categoryId: p.categoryId }))}
          />
        </div>
      ) : (
        <Panel variant="flat" className="mt-6 p-5 text-sm" style={{ color: "var(--muted)" }}>
          Abra um projeto para gerenciar categorias.
        </Panel>
      )}
    </AppShell>
  );
}

export const dynamic = "force-dynamic";
