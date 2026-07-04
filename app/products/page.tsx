import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { Kicker } from "@/components/hud";
import { ProductReviewTable } from "@/components/ProductReviewTable";
import { ProductSheetEditor } from "@/components/ProductSheetEditor";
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

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ filter?: string; view?: string }> }) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  const project = await getCurrentProject(user);
  if (!project) redirect("/projects");

  const { filter, view } = await searchParams;
  const isSheet = view === "sheet";
  const where = { ...buildWhere(filter), projectId: project.id };
  const products = await prisma.productReview.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: { aiGenerations: { orderBy: { createdAt: "desc" as const }, take: 1 } }
  });
  // Preserva filter + view ao gerar links; valor "" remove a chave.
  const qs = (extra: Record<string, string>) => {
    const merged: Record<string, string> = { filter: filter ?? "", view: view ?? "", ...extra };
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) if (v) params.set(k, v);
    const s = params.toString();
    return s ? `/products?${s}` : "/products";
  };

  return (
    <AppShell>
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <Kicker>PRODUTOS</Kicker>
          <h1 className="mt-1 text-2xl font-bold" style={{ color: "var(--ink)" }}>Produtos</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            {isSheet ? "Edição rápida em planilha (SKU, GTIN, marca, NCM, preço, estoque). Salva ao sair da célula." : "Revise produto por produto com rastreabilidade de decisoes."}
          </p>
        </div>
        <div className="inline-flex shrink-0 rounded-[10px] border p-1 text-sm font-medium" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
          <Link
            href={qs({ view: "" })}
            className="rounded-[8px] px-3 py-1.5 transition-colors hover:bg-[color:var(--line)]"
            style={!isSheet ? { background: "var(--neon)", color: "#000" } : { color: "var(--muted)" }}
          >
            Tabela
          </Link>
          <Link
            href={qs({ view: "sheet" })}
            className="rounded-[8px] px-3 py-1.5 transition-colors hover:bg-[color:var(--line)]"
            style={isSheet ? { background: "var(--neon)", color: "#000" } : { color: "var(--muted)" }}
          >
            Editar em planilha
          </Link>
        </div>
      </div>
      <div className="mb-4 flex flex-wrap gap-2">
        {filters.map(([label, value]) => {
          const active = (filter ?? "") === value;
          return (
            <Link
              key={label}
              href={qs({ filter: value })}
              className="rounded-full border px-3 py-2 text-sm font-medium transition-colors hover:bg-[color:var(--line)]"
              style={active
                ? { borderColor: "color-mix(in srgb, var(--neon) 30%, transparent)", background: "color-mix(in srgb, var(--neon) 14%, transparent)", color: "var(--green-text)" }
                : { borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
            >
              {label}
            </Link>
          );
        })}
      </div>
      {isSheet ? (
        <ProductSheetEditor
          products={products.map((p) => ({
            id: p.id,
            // Titulo efetivo: o gerado pela IA quando existe, senao o nome importado.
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
      ) : (
        <ProductReviewTable products={products} />
      )}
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
