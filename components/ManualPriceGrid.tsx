"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Input } from "@/components/ui";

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
  onChange,
  showDesiredPrice = true
}: {
  products: ManualPriceGridProduct[];
  prices: Record<string, string>;
  focusedProductId?: string | null;
  onChange: (productId: string, value: string) => void;
  showDesiredPrice?: boolean;
}) {
  const router = useRouter();
  const focusedRowRef = useRef<HTMLTableRowElement>(null);
  const [editedCosts, setEditedCosts] = useState<Record<string, string>>({});
  const [costErrors, setCostErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!focusedProductId || !focusedRowRef.current) return;
    focusedRowRef.current.scrollIntoView?.({ behavior: "smooth", block: "center" });
    // Foca especificamente o input de "Valor desejado" (nao o de "Custo", que
    // agora tambem e um <input> na mesma linha) - o handoff de finalista e
    // sobre confirmar o preco, nao o custo.
    focusedRowRef.current
      .querySelector<HTMLInputElement>('input[aria-label^="Valor desejado de "]')
      ?.focus({ preventScroll: true });
  }, [focusedProductId]);

  async function saveCost(productId: string) {
    const raw = editedCosts[productId];
    if (raw === undefined) return;
    const cost = parseBrazilianCost(raw);
    if (cost == null || cost <= 0) {
      setCostErrors((current) => ({ ...current, [productId]: "Custo inválido." }));
      return;
    }
    try {
      const response = await fetch(`/api/products/${productId}/cost`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ cost })
      });
      if (!response.ok) {
        setCostErrors((current) => ({ ...current, [productId]: "Não foi possível salvar o custo." }));
        return;
      }
      setCostErrors((current) => {
        const next = { ...current };
        delete next[productId];
        return next;
      });
      router.refresh();
    } catch {
      setCostErrors((current) => ({ ...current, [productId]: "Não foi possível salvar o custo." }));
    }
  }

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
            {showDesiredPrice && (
              <th className="px-3 py-2 font-medium" style={{ color: "var(--muted)" }}>Valor desejado (líquido)</th>
            )}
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
              <td className="px-3 py-2">
                <Input
                  aria-label={`Custo de ${product.name}`}
                  className="h-9 w-28 tabular-nums"
                  inputMode="decimal"
                  value={
                    editedCosts[product.id] ??
                    (product.cost != null ? String(product.cost) : "")
                  }
                  onChange={(event) => setEditedCosts((current) => ({
                    ...current,
                    [product.id]: event.target.value
                  }))}
                  onBlur={() => void saveCost(product.id)}
                />
                {costErrors[product.id] && (
                  <p className="mt-1 text-xs text-[color:var(--danger)]" role="alert">
                    {costErrors[product.id]}
                  </p>
                )}
              </td>
              {showDesiredPrice && (
                <td className="px-3 py-2">
                  <Input
                    aria-label={`Valor desejado de ${product.name}`}
                    className="h-9 w-32 tabular-nums"
                    inputMode="decimal"
                    value={
                      prices[product.id] ??
                      (product.defaultPrice != null ? String(product.defaultPrice) : "")
                    }
                    onChange={(event) => onChange(product.id, event.target.value)}
                  />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function parseBrazilianCost(value: string): number | null {
  const compact = value.trim().replace(/[^\d,.-]/g, "");
  if (!compact) return null;
  const normalized = compact.includes(",")
    ? compact.replace(/\./g, "").replace(",", ".")
    : compact;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}
