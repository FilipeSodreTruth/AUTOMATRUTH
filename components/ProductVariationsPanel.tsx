import Link from "next/link";
import { Layers } from "lucide-react";
import { Card } from "@/components/ui";
import { variationLabel } from "@/lib/variation-display";

export type VariationItem = {
  id: string;
  sku: string | null;
  originalName: string;
  stock: number | null;
};

// Painel da coluna esquerda mostrando as variacoes de um produto PAI:
// qual cor/atributo, SKU do cliente e estoque de cada uma.
export function ProductVariationsPanel({ variations }: { variations: VariationItem[] }) {
  if (!variations.length) return null;

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center gap-2">
        <Layers size={18} className="text-violet-600" />
        <h2 className="mr-auto text-base font-semibold">Variacoes deste produto</h2>
        <span className="rounded-full bg-violet-100 px-2.5 py-1 text-xs font-semibold text-violet-700">{variations.length}</span>
      </div>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {variations.map((variation) => {
          const label = variationLabel(variation.originalName) || "—";
          return (
            <li key={variation.id} className="flex items-center gap-3 py-2">
              <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-violet-400" />
              <Link href={`/products/${variation.id}`} className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-slate-900 dark:text-slate-100 hover:underline">{label}</p>
                <p className="truncate text-xs text-slate-500 dark:text-slate-400">SKU {variation.sku ?? "-"}</p>
              </Link>
              <span className="shrink-0 text-xs text-slate-500 dark:text-slate-400">
                {variation.stock === null || variation.stock === undefined ? "-" : `${variation.stock} un`}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">A curadoria (anuncio + descricao) e feita no pai; as variacoes herdam no export do Bling.</p>
    </Card>
  );
}
