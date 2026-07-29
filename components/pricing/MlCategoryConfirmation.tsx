"use client";

import { Loader2, RefreshCw, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

import type { PricingWorkspaceResult } from "@/components/pricing/PricingWorkspace";
import { Chip } from "@/components/hud";
import { Button, Input } from "@/components/ui";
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

function parseCategoryPath(value: string | null): Array<{ id: string; name: string }> {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value);
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry) =>
      entry && typeof entry.id === "string" && typeof entry.name === "string"
        ? [{ id: entry.id, name: entry.name }]
        : []);
  } catch {
    return [];
  }
}

function categoryBreadcrumb(suggestion: MlCategorySuggestion) {
  return suggestion.categoryPath.length > 0
    ? suggestion.categoryPath.map((entry) => entry.name).join(" > ")
    : suggestion.categoryName || "Categoria sem nome";
}

export function MlCategoryConfirmation({
  result,
  busy,
  onUpdated
}: Props) {
  const router = useRouter();
  const [selectedCategoryId, setSelectedCategoryId] = useState(
    result.categoryId || ""
  );
  const [changingCategory, setChangingCategory] = useState(false);
  const [manualQuery, setManualQuery] = useState("");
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
  const confirmedCategoryPath = parseCategoryPath(result.categoryPath);
  const confirmed = isConfirmedMlPricingCategory(result.categoryStatus);
  const controlsBusy = busy || activeOperation !== null;

  useEffect(() => {
    setSelectedCategoryId(result.categoryId || "");
    setChangingCategory(false);
    setManualQuery("");
    setError("");
  }, [result.id]);

  useEffect(() => () => {
    generation.current += 1;
  }, []);

  async function refreshSuggestions(query?: string) {
    const requestGeneration = ++generation.current;
    setActiveOperation("refresh");
    setError("");
    try {
      const response = await fetch(
        `/api/pricing/results/${encodeURIComponent(result.id)}/category`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(query ? { action: "refresh", query } : { action: "refresh" })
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
      const next = query
        // Busca manual: so troca as opcoes na tela, nao mexe na categoria ja
        // confirmada ate o usuario escolher e clicar em "Confirmar categoria".
        ? { ...result, categorySuggestions: JSON.stringify(nextSuggestions) }
        : {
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
      setChangingCategory(false);
      setManualQuery("");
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

  const showPicker = !confirmed || changingCategory;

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
                {confirmedCategoryPath.length > 0
                  ? confirmedCategoryPath.map((entry) => entry.name).join(" > ")
                  : result.categoryName || "Categoria sem nome"}
                {" "}· {result.categoryId}
              </span>
            </div>
          )}
        </div>
        {confirmed && !changingCategory ? (
          <Button
            variant="secondary"
            className="h-9 px-3"
            disabled={controlsBusy}
            onClick={() => setChangingCategory(true)}
          >
            Alterar categoria
          </Button>
        ) : !confirmed && suggestions.length === 0 && (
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

      {showPicker && (
        <div className="mt-3">
          <p className="text-xs" style={{ color: "var(--muted)" }}>
            {confirmed
              ? "Busque outra categoria ou escolha entre as sugestões abaixo."
              : "Escolha a categoria correta para liberar a aprovação."}
          </p>

          <form
            className="mt-2 flex flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (manualQuery.trim()) void refreshSuggestions(manualQuery);
            }}
          >
            <label className="relative min-w-48 flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" size={14} style={{ color: "var(--muted)" }} />
              <Input
                aria-label="Buscar categoria no Mercado Livre"
                className="h-9 w-full pl-8 text-sm"
                placeholder="Buscar categoria (ex.: blusa térmica feminina)"
                value={manualQuery}
                disabled={controlsBusy}
                onChange={(event) => setManualQuery(event.target.value)}
              />
            </label>
            <Button
              type="submit"
              variant="secondary"
              className="h-9 px-3"
              disabled={controlsBusy || !manualQuery.trim()}
            >
              {activeOperation === "refresh"
                ? <Loader2 size={15} className="animate-spin" />
                : "Buscar"}
            </Button>
            {changingCategory && (
              <Button
                type="button"
                variant="secondary"
                className="h-9 px-3"
                disabled={controlsBusy}
                onClick={() => {
                  setChangingCategory(false);
                  setManualQuery("");
                  setSelectedCategoryId(result.categoryId || "");
                }}
              >
                Cancelar
              </Button>
            )}
          </form>

          {suggestions.length > 0 && (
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
                      {categoryBreadcrumb(suggestion)}
                    </span>
                    <span className="ml-2 text-xs" style={{ color: "var(--muted)" }}>
                      {suggestion.categoryId}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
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
