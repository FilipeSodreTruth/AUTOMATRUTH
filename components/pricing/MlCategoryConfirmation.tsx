"use client";

import { Loader2, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import type { PricingWorkspaceResult } from "@/components/pricing/PricingWorkspace";
import { Chip } from "@/components/hud";
import { Button } from "@/components/ui";
import {
  isConfirmedMlPricingCategory,
  parseMlCategorySuggestions,
  type MlCategorySuggestion
} from "@/lib/ml-pricing-category";

type Props = {
  result: PricingWorkspaceResult;
  busy: boolean;
  onUpdated(next: PricingWorkspaceResult): void;
};

export function MlCategoryConfirmation({
  result,
  busy,
  onUpdated
}: Props) {
  const router = useRouter();
  const [selectedCategoryId, setSelectedCategoryId] = useState(
    result.categoryId || ""
  );
  const [activeOperation, setActiveOperation] =
    useState<"refresh" | "confirm" | null>(null);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const resultId = useRef(result.id);
  if (resultId.current !== result.id) {
    resultId.current = result.id;
    generation.current += 1;
  }
  const suggestions = parseMlCategorySuggestions(result.categorySuggestions);
  const confirmed = isConfirmedMlPricingCategory(result.categoryStatus);
  const controlsBusy = busy || activeOperation !== null;

  useEffect(() => {
    setSelectedCategoryId(result.categoryId || "");
    setError("");
  }, [result.id]);

  useEffect(() => () => {
    generation.current += 1;
  }, []);

  async function refreshSuggestions() {
    const requestGeneration = ++generation.current;
    setActiveOperation("refresh");
    setError("");
    try {
      const response = await fetch(
        `/api/pricing/results/${encodeURIComponent(result.id)}/category`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ action: "refresh" })
        }
      );
      const data = await response.json().catch(() => null);
      if (requestGeneration !== generation.current) return;
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "Não foi possível atualizar as categorias.");
      }
      const nextSuggestions = Array.isArray(data.suggestions)
        ? data.suggestions.slice(0, 3) as MlCategorySuggestion[]
        : [];
      const first = nextSuggestions[0];
      const next = {
        ...result,
        categoryId: first?.categoryId ?? null,
        categoryName: first?.categoryName || null,
        categoryStatus: first ? "suggested" as const : "missing" as const,
        categorySuggestions: JSON.stringify(nextSuggestions)
      };
      setSelectedCategoryId(first?.categoryId ?? "");
      flushSync(() => onUpdated(next));
      router.refresh();
    } catch (caught) {
      if (requestGeneration === generation.current) {
        setError(caught instanceof Error
          ? caught.message
          : "Não foi possível atualizar as categorias.");
      }
    } finally {
      if (requestGeneration === generation.current) setActiveOperation(null);
    }
  }

  async function confirmCategory() {
    if (!selectedCategoryId) return;
    const requestGeneration = ++generation.current;
    setActiveOperation("confirm");
    setError("");
    try {
      const response = await fetch(
        `/api/pricing/results/${encodeURIComponent(result.id)}/category`,
        {
          method: "PUT",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ categoryId: selectedCategoryId })
        }
      );
      const data = await response.json().catch(() => null);
      if (requestGeneration !== generation.current) return;
      if (!response.ok || !data?.ok || !data.result) {
        throw new Error(data?.error || "Não foi possível confirmar a categoria.");
      }
      const nextScenarios = Array.isArray(data.result.scenarios)
        ? data.result.scenarios.map((
          scenario: NonNullable<PricingWorkspaceResult["scenarios"]>[number]
        ) => ({
          ...scenario,
          id: scenario.id ?? result.scenarios?.find((current) =>
            current.listingTypeId === scenario.listingTypeId &&
            current.buyerShippingStatus === scenario.buyerShippingStatus
          )?.id
        }))
        : result.scenarios;
      flushSync(() => onUpdated({
        ...result,
        ...data.result,
        scenarios: nextScenarios
      }));
      router.refresh();
    } catch (caught) {
      if (requestGeneration === generation.current) {
        setError(caught instanceof Error
          ? caught.message
          : "Não foi possível confirmar a categoria.");
      }
    } finally {
      if (requestGeneration === generation.current) setActiveOperation(null);
    }
  }

  return (
    <section
      className="rounded-card border p-4"
      style={{ borderColor: "var(--line)" }}
      aria-labelledby={`ml-category-${result.id}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 id={`ml-category-${result.id}`} className="text-sm font-semibold" style={{ color: "var(--ink)" }}>
            Categoria Mercado Livre
          </h4>
          {confirmed && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Chip tone="ok">{categoryOrigin(result.categoryStatus)}</Chip>
              <span className="text-sm font-medium" style={{ color: "var(--ink)" }}>
                {result.categoryName || "Categoria sem nome"} · {result.categoryId}
              </span>
            </div>
          )}
        </div>
        {!confirmed && suggestions.length === 0 && (
          <Button
            variant="secondary"
            className="h-9 px-3"
            disabled={controlsBusy}
            onClick={() => void refreshSuggestions()}
          >
            {activeOperation === "refresh"
              ? <Loader2 size={15} className="animate-spin" />
              : <RefreshCw size={15} />}
            Tentar categorizar novamente
          </Button>
        )}
      </div>

      {!confirmed && suggestions.length > 0 && (
        <div className="mt-3">
          <p className="text-xs" style={{ color: "var(--muted)" }}>
            Escolha a categoria correta para liberar a aprovação.
          </p>
          <div className="mt-2 grid gap-2">
            {suggestions.slice(0, 3).map((suggestion) => (
              <label
                key={suggestion.categoryId}
                className="flex cursor-pointer items-start gap-3 rounded-control border px-3 py-2 text-sm"
                style={{ borderColor: "var(--line)" }}
              >
                <input
                  type="radio"
                  name={`ml-category-${result.id}`}
                  value={suggestion.categoryId}
                  checked={selectedCategoryId === suggestion.categoryId}
                  disabled={controlsBusy}
                  onChange={() => setSelectedCategoryId(suggestion.categoryId)}
                />
                <span>
                  <span className="font-medium" style={{ color: "var(--ink)" }}>
                    {suggestion.categoryName || "Categoria sem nome"}
                  </span>
                  <span className="ml-2 text-xs" style={{ color: "var(--muted)" }}>
                    {suggestion.categoryId}
                  </span>
                </span>
              </label>
            ))}
          </div>
          <Button
            className="mt-3 h-9 px-3"
            disabled={controlsBusy || !selectedCategoryId}
            onClick={() => void confirmCategory()}
          >
            {activeOperation === "confirm" && <Loader2 size={15} className="animate-spin" />}
            Confirmar categoria
          </Button>
        </div>
      )}

      {error && (
        <p className="mt-3 text-sm text-[color:var(--danger)]" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

function categoryOrigin(status: PricingWorkspaceResult["categoryStatus"]) {
  if (status === "confirmed_listing") return "Anúncio confirmado";
  if (status === "confirmed_catalog") return "Catálogo confirmado";
  return "Confirmação manual";
}
