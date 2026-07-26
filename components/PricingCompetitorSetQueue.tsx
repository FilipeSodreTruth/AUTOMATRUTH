"use client";

import { useEffect, useState } from "react";

import {
  PricingCompetitorSetPanel,
  type PricingCompetitorSetData
} from "@/components/PricingCompetitorSetPanel";

export type PricingCompetitorProductSummary = {
  productId: string;
  productName: string;
  hasSuccessfulRefresh: boolean;
  competitorSet: PricingCompetitorSetData;
};

export function PricingCompetitorSetQueue({
  products
}: {
  products: PricingCompetitorProductSummary[];
}) {
  const [currentProducts, setCurrentProducts] = useState(products);
  useEffect(() => setCurrentProducts(products), [products]);
  const pending = currentProducts.filter(needsCompetitorReview);
  const prioritizedProducts = prioritizeCompetitorProducts(currentProducts);

  const updateProduct = (productId: string, competitorSet: PricingCompetitorSetData) => {
    setCurrentProducts((current) => updateCompetitorProduct(current, productId, competitorSet));
  };

  if (!prioritizedProducts.length) return null;

  return (
    <section className="mt-8" aria-labelledby="competitor-set-queue-title">
      <div className="mb-3">
        <h2 id="competitor-set-queue-title" className="text-lg font-semibold" style={{ color: "var(--ink)" }}>
          Concorrentes Mercado Livre
        </h2>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          {pending.length
            ? `${pending.length} ${pending.length === 1 ? "produto pendente" : "produtos pendentes"}`
            : "Todos os conjuntos estao atualizados"}
        </p>
      </div>
      <div className="grid gap-3">
        {prioritizedProducts.map((product) => (
          <PricingCompetitorSetPanel
            key={product.productId}
            productId={product.productId}
            productName={product.productName}
            initialSet={product.competitorSet}
            onSetChange={(competitorSet) => updateProduct(product.productId, competitorSet)}
          />
        ))}
      </div>
    </section>
  );
}

export function needsCompetitorReview(product: PricingCompetitorProductSummary) {
  return (
    product.competitorSet.activeCount === 0 ||
    product.competitorSet.status !== "active" ||
    !product.hasSuccessfulRefresh
  );
}

export function prioritizeCompetitorProducts(products: PricingCompetitorProductSummary[]) {
  return [
    ...products.filter(needsCompetitorReview),
    ...products.filter((product) => !needsCompetitorReview(product))
  ];
}

export function updateCompetitorProduct(
  products: PricingCompetitorProductSummary[],
  productId: string,
  competitorSet: PricingCompetitorSetData
) {
  return products.map((product) =>
    product.productId === productId
      ? {
          ...product,
          hasSuccessfulRefresh: competitorSet.hasSuccessfulRefresh,
          competitorSet
        }
      : product
  );
}
