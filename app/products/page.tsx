import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { ProductReviewTable } from "@/components/ProductReviewTable";
import { getCurrentProject } from "@/lib/project-context";
import { prisma } from "@/lib/prisma";
import { getSessionUser } from "@/lib/session";

const filters = [
  ["Todos", ""],
  ["Pendentes", "pending_review"],
  ["Alta confianca", "alta"],
  ["Media confianca", "media"],
  ["Baixa confianca", "baixa"],
  ["Aprovados", "confirmed"],
  ["Rejeitados", "ignored_ml"],
  ["Sem resultado", "sem_resultado"],
  ["Com GTIN", "com_gtin"],
  ["Com link informado", "com_link"],
  ["Produto pai", "parent"],
  ["Produto simples", "simple"],
  ["Variações", "variation"]
];

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ filter?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");

  const { filter } = await searchParams;
  const where = { ...buildWhere(filter), projectId: project.id };
  const products = await prisma.productReview.findMany({ where, orderBy: { createdAt: "desc" } });

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Produtos</h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">Revise produto por produto com rastreabilidade de decisoes.</p>
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        {filters.map(([label, value]) => <Link key={label} className="rounded-full border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm font-medium hover:bg-slate-50 dark:hover:bg-slate-800" href={value ? `/products?filter=${value}` : "/products"}>{label}</Link>)}
      </div>
      <ProductReviewTable products={products} />
    </AppShell>
  );
}

function buildWhere(filter?: string) {
  if (!filter) return {};
  if (["pending_review", "confirmed", "ignored_ml"].includes(filter)) return { status: filter };
  if (["alta", "media", "baixa"].includes(filter)) return { confidenceLevel: filter };
  if (filter === "sem_resultado") return { candidates: { none: {} } };
  if (filter === "com_gtin") return { gtin: { not: null } };
  if (filter === "com_link") return { linkParse: { not: null } };
  if (filter === "parent") return { relationType: "parent" };
  if (filter === "simple") return { relationType: "simple" };
  if (filter === "variation") return { relationType: "variation" };
  return {};
}

export const dynamic = "force-dynamic";
