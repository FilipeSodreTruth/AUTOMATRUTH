import Link from "next/link";
import { MercadoLivreCandidate, ProductReview, ReviewDecision } from "@prisma/client";
import { scorePercent } from "@/components/Badges";
import { Chip, Panel, Score } from "@/components/hud";
import { LinkButton } from "@/components/ui";
import { productStatusTone } from "@/lib/hud";
import { productStatusLabel, shortDate } from "@/lib/utils";

type ProductWithDecision = ProductReview & {
  decisions?: Array<ReviewDecision & { candidate: MercadoLivreCandidate | null }>;
};

export function ProductReviewTable({ products }: { products: ProductWithDecision[] }) {
  return (
    <Panel variant="flat">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[1080px] text-left text-sm">
          <thead className="border-b text-xs uppercase" style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--muted)" }}>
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
          <tbody className="divide-y divide-[color:var(--line)]">
            {products.map((product) => {
              const latestDecision = product.decisions?.[0];
              const linkedCandidate = latestDecision?.candidate;
              const linkedTitle = linkedCandidate?.title || linkedCandidate?.name || "-";
              const linkedUrl = linkedCandidate?.permalink || "";
              return (
              <tr key={product.id} className="hover:bg-[color:var(--line)]">
                <td className="max-w-[320px] px-4 py-3 font-medium">
                  <Link href={`/products/${product.id}`} style={{ color: "var(--ink)" }} className="hover:underline">
                    {product.originalName}
                  </Link>
                </td>
              <td className="px-4 py-3" style={{ color: "var(--muted)" }}><code className="font-mono">{product.sku ?? "-"}</code></td>
              <td className="px-4 py-3" style={{ color: "var(--muted)" }}><code className="font-mono">{product.gtin ?? "-"}</code></td>
                <td className="px-4 py-3" style={{ color: "var(--muted)" }}>{product.relationType ?? product.productType ?? "-"}</td>
                <td className="px-4 py-3"><Chip tone={productStatusTone(product.status)}>{productStatusLabel(product.status)}</Chip></td>
                <td className="px-4 py-3">
                  {product.scoreChosen === null || product.scoreChosen === undefined
                    ? <span style={{ color: "var(--muted)" }}>-</span>
                    : <Score value={scorePercent(product.scoreChosen)} />}
                </td>
                <td className="max-w-[280px] px-4 py-3">
                  {linkedCandidate ? (
                    <div className="space-y-1">
                      <p className="truncate font-medium" style={{ color: "var(--ink)" }}>{linkedTitle}</p>
                      {linkedUrl ? (
                        <a className="text-xs font-medium hover:underline" style={{ color: "var(--green-text)" }} href={linkedUrl} target="_blank" rel="noreferrer">Abrir anuncio</a>
                      ) : (
                        <p className="text-xs" style={{ color: "var(--muted)" }}>Sem link</p>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs" style={{ color: "var(--muted)" }}>Nenhum anuncio confirmado</span>
                  )}
                </td>
                <td className="px-4 py-3" style={{ color: "var(--muted)" }}>{shortDate(product.createdAt)}</td>
                <td className="px-4 py-3 text-right"><LinkButton href={`/products/${product.id}`}>{linkedCandidate ? "Trocar" : "Revisar"}</LinkButton></td>
              </tr>
            )})}
          </tbody>
        </table>
      </div>
      {products.length === 0 && <div className="p-8 text-center text-sm" style={{ color: "var(--muted)" }}>Nenhum produto encontrado para este filtro.</div>}
    </Panel>
  );
}
