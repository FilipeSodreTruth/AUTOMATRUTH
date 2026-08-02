"use client";

import { useEffect, useRef } from "react";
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
  focusedProductId = null,
  onChange
}: {
  products: ManualPriceGridProduct[];
  prices: Record<string, string>;
  focusedProductId?: string | null;
  onChange: (productId: string, value: string) => void;
}) {
  const focusedRowRef = useRef<HTMLTableRowElement>(null);

  useEffect(() => {
    if (!focusedProductId || !focusedRowRef.current) return;
    focusedRowRef.current.scrollIntoView?.({ behavior: "smooth", block: "center" });
    focusedRowRef.current.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }, [focusedProductId]);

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
            <tr
              key={product.id}
              ref={product.id === focusedProductId ? focusedRowRef : undefined}
              aria-current={product.id === focusedProductId ? "true" : undefined}
              className="border-t"
              style={{
                borderColor: "var(--line)",
                background: product.id === focusedProductId
                  ? "color-mix(in srgb, var(--neon) 10%, transparent)"
                  : undefined
              }}
            >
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
