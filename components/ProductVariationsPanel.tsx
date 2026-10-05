import Link from "next/link";
import { Layers } from "lucide-react";
import { Chip, Panel } from "@/components/hud";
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
    <Panel variant="flat" className="p-5">
      <div className="mb-4 flex items-center gap-2">
        <Layers size={18} style={{ color: "var(--info)" }} />
        <h2 className="mr-auto text-base font-semibold" style={{ color: "var(--ink)" }}>Variações deste produto</h2>
        <Chip tone="info">{variations.length}</Chip>
      </div>
      <ul className="divide-y divide-[color:var(--line)]">
        {variations.map((variation) => {
          const label = variationLabel(variation.originalName) || "—";
          return (
            <li key={variation.id} className="flex items-center gap-3 py-2">
              <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: "var(--info)" }} />
              <Link href={`/products/${variation.id}`} className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium hover:underline" style={{ color: "var(--ink)" }}>{label}</p>
                <p className="truncate text-xs" style={{ color: "var(--muted)" }}>SKU <code className="font-mono">{variation.sku ?? "-"}</code></p>
              </Link>
              <span className="shrink-0 text-xs tabular-nums" style={{ color: "var(--muted)" }}>
                {variation.stock === null || variation.stock === undefined ? "-" : `${variation.stock} un`}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>A fonte geral vem do pai; quando houver descrição manual própria, a variação combina esse conteúdo com a fonte do pai.</p>
    </Panel>
  );
}
