"use client";

import { Input } from "@/components/ui";
import { money } from "@/lib/utils";

export type ManualPriceGridProduct = {
  id: string;
  sku: string | null;
  name: string;
  cost: number | null;
  defaultPrice: number | null;
};

export function ManualPriceGrid({
  products,
  prices,
  onChange
}: {
  products: ManualPriceGridProduct[];
  prices: Record<string, string>;
  onChange: (productId: string, value: string) => void;
}) {
  return (
    <div
      className="mt-4 max-h-80 overflow-y-auto rounded-card border"
      style={{ borderColor: "var(--line)", background: "var(--panel)" }}
    >
      <table className="w-full text-left text-sm">
        <thead style={{ background: "var(--panel-inset)" }}>
          <tr>
            <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Produto / SKU</th>
            <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Custo</th>
            <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Preço manual</th>
          </tr>
        </thead>
        <tbody>
          {products.map((product) => (
            <tr key={product.id} className="border-t" style={{ borderColor: "var(--line)" }}>
              <td className="px-3 py-2">
                <p className="font-medium" style={{ color: "var(--ink)" }}>{product.name}</p>
                <p className="text-xs" style={{ color: "var(--muted)" }}>{product.sku || "Sem SKU"}</p>
              </td>
              <td className="px-3 py-2 tabular-nums">
                {product.cost != null ? money(product.cost) : "—"}
              </td>
              <td className="px-3 py-2">
                <Input
                  aria-label={`Preço manual de ${product.name}`}
                  className="h-9 w-32 tabular-nums"
                  inputMode="decimal"
                  value={
                    prices[product.id] ??
                    (product.defaultPrice != null ? String(product.defaultPrice) : "")
                  }
                  onChange={(event) => onChange(product.id, event.target.value)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
