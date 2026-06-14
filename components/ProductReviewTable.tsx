import Link from "next/link";
import { MercadoLivreCandidate, ProductReview, ReviewDecision } from "@prisma/client";
import { ScoreBadge, StatusBadge } from "@/components/Badges";
import { LinkButton } from "@/components/ui";
import { shortDate } from "@/lib/utils";

type ProductWithDecision = ProductReview & {
  decisions?: Array<ReviewDecision & { candidate: MercadoLivreCandidate | null }>;
};

export function ProductReviewTable({ products }: { products: ProductWithDecision[] }) {
  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-soft">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1080px] text-left text-sm">
          <thead className="bg-slate-100 dark:bg-slate-800 text-xs uppercase text-slate-500 dark:text-slate-400">
            <tr>
              <th className="px-4 py-3">Produto</th>
              <th className="px-4 py-3">SKU</th>
              <th className="px-4 py-3">GTIN</th>
              <th className="px-4 py-3">Tipo</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Score</th>
              <th className="px-4 py-3">Anuncio vinculado</th>
              <th className="px-4 py-3">Entrada</th>
              <th className="px-4 py-3"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {products.map((product) => {
              const latestDecision = product.decisions?.[0];
              const linkedCandidate = latestDecision?.candidate;
              const linkedTitle = linkedCandidate?.title || linkedCandidate?.name || "-";
              const linkedUrl = linkedCandidate?.permalink || "";
              return (
              <tr key={product.id} className="hover:bg-slate-50 dark:hover:bg-slate-800">
                <td className="max-w-[320px] px-4 py-3 font-medium text-slate-900 dark:text-slate-100"><Link href={`/products/${product.id}`}>{product.originalName}</Link></td>
                <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{product.sku ?? "-"}</td>
                <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{product.gtin ?? "-"}</td>
                <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{product.relationType ?? product.productType ?? "-"}</td>
                <td className="px-4 py-3"><StatusBadge status={product.status} /></td>
                <td className="px-4 py-3"><ScoreBadge score={product.scoreChosen} /></td>
                <td className="max-w-[280px] px-4 py-3 text-slate-600 dark:text-slate-300">
                  {linkedCandidate ? (
                    <div className="space-y-1">
                      <p className="truncate font-medium text-slate-800 dark:text-slate-200">{linkedTitle}</p>
                      {linkedUrl ? (
                        <a className="text-xs font-medium text-blue-700 hover:underline" href={linkedUrl} target="_blank" rel="noreferrer">Abrir anuncio</a>
                      ) : (
                        <p className="text-xs text-slate-500 dark:text-slate-400">Sem link</p>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-slate-500 dark:text-slate-400">Nenhum anuncio confirmado</span>
                  )}
                </td>
                <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{shortDate(product.createdAt)}</td>
                <td className="px-4 py-3 text-right"><LinkButton href={`/products/${product.id}`}>{linkedCandidate ? "Trocar" : "Revisar"}</LinkButton></td>
              </tr>
            )})}
          </tbody>
        </table>
      </div>
      {products.length === 0 && <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">Nenhum produto encontrado para este filtro.</div>}
    </div>
  );
}
