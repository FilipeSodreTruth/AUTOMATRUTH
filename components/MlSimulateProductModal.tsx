"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronRight, Loader2, Search, X } from "lucide-react";
import { Button, Input, Select } from "@/components/ui";
import {
  feeLabel,
  listingTypePresentation,
  scenarioMetadataPresentation,
  unavailableScenarioMessage
} from "@/components/PricingDecisionTable";
import { money, parseBrazilianNumber } from "@/lib/utils";

type MlCategorySuggestion = {
  categoryId: string;
  categoryName: string;
  categoryPath: Array<{ id: string; name: string }>;
};

type SimulatedScenario = {
  suggestedPrice: number | null;
  saleFeeAmount: number | null;
  percentageFee: number | null;
  fixedFeeAmount: number | null;
  shippingCostAmount: number | null;
  netReceivable: number | null;
  netProfit: number | null;
  netMarginPercent: number | null;
  quoteConfidence: "official" | "unavailable";
  missingContext: string | null;
  listingTypeId: string;
  buyerFreeShipping: boolean;
  quoteSource: string | null;
  billableWeightG: number | null;
  shippingDiscountRate: number | null;
  shippingDiscountType: string | null;
  shippingPromotedAmount: number | null;
};


function percent(value: number | null) {
  return typeof value === "number" ? `${value.toFixed(0)}%` : "--";
}

function profitTone(profit: number | null) {
  return profit != null && profit <= 0 ? "var(--danger)" : "var(--ok)";
}

function CategoryTrail({
  path,
  leafName
}: {
  path: Array<{ id: string; name: string }>;
  leafName: string;
}) {
  if (path.length === 0) {
    return <span style={{ color: "var(--ink)" }}>{leafName || "Categoria sem nome"}</span>;
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {path.map((entry, index) => {
        const isLast = index === path.length - 1;
        return (
          <span key={entry.id} className="inline-flex items-center gap-1">
            {index > 0 && <ChevronRight size={12} style={{ color: "var(--muted)" }} />}
            <span style={{ color: isLast ? "var(--ink)" : "var(--muted)", fontWeight: isLast ? 500 : 400 }}>
              {entry.name}
            </span>
          </span>
        );
      })}
    </span>
  );
}

export function MlSimulateProductModal({
  projectId,
  onClose
}: {
  projectId: string;
  onClose: () => void;
}) {
  const [productName, setProductName] = useState("");
  const [cost, setCost] = useState("");
  const [weightG, setWeightG] = useState("");
  const [heightCm, setHeightCm] = useState("");
  const [widthCm, setWidthCm] = useState("");
  const [lengthCm, setLengthCm] = useState("");
  const [marginPercent, setMarginPercent] = useState("");
  const [taxPercent, setTaxPercent] = useState("");
  const [extraPercent, setExtraPercent] = useState("");
  const [extraFixedFee, setExtraFixedFee] = useState("");
  const [listingTypeId, setListingTypeId] = useState<"gold_special" | "gold_pro">("gold_special");
  const [buyerFreeShipping, setBuyerFreeShipping] = useState(false);
  const [sellerReputation, setSellerReputation] = useState("verde");

  const [categoryQuery, setCategoryQuery] = useState("");
  const [categorySuggestions, setCategorySuggestions] = useState<MlCategorySuggestion[]>([]);
  const [categoryId, setCategoryId] = useState("");
  const [categoryName, setCategoryName] = useState("");
  const [categoryPath, setCategoryPath] = useState<Array<{ id: string; name: string }>>([]);
  const [searchingCategory, setSearchingCategory] = useState(false);
  const [categoryError, setCategoryError] = useState("");

  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState("");
  const [scenario, setScenario] = useState<SimulatedScenario | null>(null);
  // Preco de venda editavel: sai da margem desejada, mas o operador pode
  // sobrescrever pra ver a margem daquele preco (mesmo comportamento do
  // ProductSimulator da precificacao avulsa).
  const [salePrice, setSalePrice] = useState("");
  const [repricing, setRepricing] = useState(false);
  const repriceId = useRef(0);

  const boxRef = useRef<HTMLDivElement | null>(null);
  const prevFocus = useRef<HTMLElement | null>(null);
  // Depois da primeira simulacao manual, trocar tipo de anuncio ou frete
  // recalcula sozinho - mesmo comportamento do "Simular anuncio" existente
  // (ProductSimulator, components/PricingDecisionTable.tsx).
  const hasSimulatedOnce = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Focus trap: guarda o foco anterior, entra no dialog, Tab circula dentro,
  // e ao fechar devolve o foco ao elemento que abriu. Componente so e montado
  // enquanto o modal esta aberto, entao os efeitos rodam direto no mount.
  useEffect(() => {
    prevFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = () =>
      Array.from(boxRef.current?.querySelectorAll<HTMLElement>("button, input, select, a[href], [tabindex]:not([tabindex='-1'])") ?? [])
        .filter((el) => !el.hasAttribute("disabled"));
    const alvo = boxRef.current?.querySelector<HTMLElement>("input") ?? focusables()[0];
    alvo?.focus();
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const els = focusables();
      if (!els.length) return;
      const first = els[0];
      const last = els[els.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    window.addEventListener("keydown", onTab);
    return () => {
      window.removeEventListener("keydown", onTab);
      prevFocus.current?.focus();
    };
  }, []);

  async function searchCategory() {
    if (!categoryQuery.trim()) return;
    setSearchingCategory(true);
    setCategoryError("");
    try {
      const response = await fetch("/api/ml/category-search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: categoryQuery })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "Não foi possível buscar categorias.");
      }
      setCategorySuggestions(data.suggestions || []);
    } catch (caught) {
      setCategoryError(caught instanceof Error ? caught.message : "Não foi possível buscar categorias.");
    } finally {
      setSearchingCategory(false);
    }
  }

  function selectCategory(suggestion: MlCategorySuggestion) {
    setCategoryId(suggestion.categoryId);
    setCategoryName(suggestion.categoryName);
    setCategoryPath(suggestion.categoryPath);
  }

  function simulationBody() {
    return {
      cost,
      weightG,
      heightCm,
      widthCm,
      lengthCm,
      categoryId,
      categoryName,
      listingTypeId,
      buyerFreeShipping,
      sellerReputation,
      marginPercent,
      taxPercent,
      extraPercent,
      extraFixedFee
    };
  }

  async function simulate() {
    hasSimulatedOnce.current = true;
    setSimulating(true);
    setError("");
    setScenario(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/simulate-ml-price`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(simulationBody())
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "Não foi possível simular o preço.");
      }
      setScenario(data.scenario);
      setSalePrice(data.scenario?.suggestedPrice != null ? String(data.scenario.suggestedPrice) : "");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível simular o preço.");
    } finally {
      setSimulating(false);
    }
  }

  // Recota o MESMO cenario num preco fixo: comissao e frete oficiais daquele
  // preco, margem/lucro recalculados por cima. Ultima resposta ganha.
  async function repriceAt(nextPrice: number) {
    const current = ++repriceId.current;
    setRepricing(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${projectId}/simulate-ml-price`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...simulationBody(), price: nextPrice })
      });
      const data = await response.json().catch(() => null);
      if (repriceId.current !== current) return;
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "Não foi possível simular o preço.");
      }
      setScenario(data.scenario);
    } catch (caught) {
      if (repriceId.current !== current) return;
      setError(caught instanceof Error ? caught.message : "Não foi possível simular o preço.");
    } finally {
      if (repriceId.current === current) setRepricing(false);
    }
  }

  useEffect(() => {
    if (!hasSimulatedOnce.current) return;
    void simulate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listingTypeId, buyerFreeShipping]);

  useEffect(() => {
    if (!scenario) return;
    const parsed = parseBrazilianNumber(salePrice);
    if (parsed == null || parsed <= 0 || parsed === scenario.suggestedPrice) return;
    const timer = setTimeout(() => { void repriceAt(parsed); }, 500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [salePrice, scenario]);

  const metadata = scenario ? scenarioMetadataPresentation(scenario) : null;

  const salePriceField = (
    <div>
      <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Preço de venda (editável)</p>
      <div className="mt-1 flex items-center gap-2">
        <Input
          aria-label="Preço de venda"
          className="h-9 w-32 tabular-nums font-semibold"
          inputMode="decimal"
          value={salePrice}
          onChange={(e) => setSalePrice(e.target.value)}
        />
        {repricing && <Loader2 size={14} className="animate-spin" style={{ color: "var(--muted)" }} />}
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "var(--overlay)" }}
      role="dialog"
      aria-modal="true"
      aria-label="Simular produto Mercado Livre"
    >
      <div
        ref={boxRef}
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-card border shadow-xl"
        style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      >
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: "var(--line)" }}>
          <h3 className="text-lg font-semibold" style={{ color: "var(--ink)" }}>Simular produto — Mercado Livre</h3>
          <button
            className="inline-flex h-9 w-9 items-center justify-center rounded-full border hover:bg-[color:var(--line)]"
            style={{ borderColor: "var(--line)" }}
            onClick={onClose}
            aria-label="Fechar modal"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-5">
          <label className="block text-xs font-medium" style={{ color: "var(--muted)" }}>
            Nome do produto (opcional)
            <Input className="mt-1 h-9 w-full" value={productName} onChange={(e) => setProductName(e.target.value)} />
          </label>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Custo (R$)
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={cost} onChange={(e) => setCost(e.target.value)} placeholder="59,90" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Peso (g)
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={weightG} onChange={(e) => setWeightG(e.target.value)} placeholder="500" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Altura (cm)
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={heightCm} onChange={(e) => setHeightCm(e.target.value)} />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Largura (cm)
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={widthCm} onChange={(e) => setWidthCm(e.target.value)} />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Comprimento (cm)
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={lengthCm} onChange={(e) => setLengthCm(e.target.value)} />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Reputação
              <Select className="mt-1 h-9 w-full" value={sellerReputation} onChange={(e) => setSellerReputation(e.target.value)}>
                <option value="verde">Verde / Sem reputação</option>
                <option value="amarelo">Amarela</option>
                <option value="laranja_vermelho">Laranja / Vermelha</option>
              </Select>
            </label>
          </div>

          <div className="mt-4">
            <p className="text-xs font-medium" style={{ color: "var(--muted)" }}>Categoria Mercado Livre</p>
            {categoryId ? (
              <div className="mt-1 flex items-center justify-between rounded-control border px-3 py-2 text-sm" style={{ borderColor: "var(--line)" }}>
                <span className="inline-flex items-center gap-1">
                  <CategoryTrail path={categoryPath} leafName={categoryName} />
                  <span style={{ color: "var(--muted)" }}>· {categoryId}</span>
                </span>
                <Button variant="secondary" className="h-8 px-3" onClick={() => { setCategoryId(""); setCategoryName(""); setCategoryPath([]); }}>
                  Trocar
                </Button>
              </div>
            ) : (
              <>
                <form
                  className="mt-1 flex flex-wrap items-center gap-2"
                  onSubmit={(event) => { event.preventDefault(); void searchCategory(); }}
                >
                  <label className="relative min-w-48 flex-1">
                    <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" size={14} style={{ color: "var(--muted)" }} />
                    <Input
                      aria-label="Buscar categoria no Mercado Livre"
                      className="h-9 w-full pl-8 text-sm"
                      placeholder="Buscar categoria (ex.: blusa térmica feminina)"
                      value={categoryQuery}
                      onChange={(e) => setCategoryQuery(e.target.value)}
                    />
                  </label>
                  <Button type="submit" variant="secondary" className="h-9 px-3" disabled={searchingCategory || !categoryQuery.trim()}>
                    {searchingCategory ? <Loader2 size={15} className="animate-spin" /> : "Buscar"}
                  </Button>
                </form>
                {categorySuggestions.length > 0 && (
                  <div className="mt-2 grid gap-2">
                    {categorySuggestions.map((suggestion) => (
                      <button
                        key={suggestion.categoryId}
                        type="button"
                        className="flex items-start gap-3 rounded-control border px-3 py-2 text-left text-sm"
                        style={{ borderColor: "var(--line)" }}
                        onClick={() => selectCategory(suggestion)}
                      >
                        <CategoryTrail path={suggestion.categoryPath} leafName={suggestion.categoryName} />
                        <span className="ml-2 text-xs" style={{ color: "var(--muted)" }}>{suggestion.categoryId}</span>
                      </button>
                    ))}
                  </div>
                )}
                {categoryError && <p className="mt-2 text-sm" style={{ color: "var(--danger)" }}>{categoryError}</p>}
              </>
            )}
          </div>

          <div className="mt-4">
            <p className="text-xs font-medium" style={{ color: "var(--muted)" }}>Tipo de anúncio</p>
            <div className="mt-1 flex h-10 w-full max-w-sm rounded-md border p-0.5" style={{ borderColor: "var(--line)" }}>
              <button
                type="button"
                onClick={() => setListingTypeId("gold_special")}
                className="flex-1 rounded px-3 text-sm font-semibold"
                style={{ background: listingTypeId === "gold_special" ? "var(--ink)" : "transparent", color: listingTypeId === "gold_special" ? "var(--panel)" : "var(--muted)" }}
              >
                Clássico
              </button>
              <button
                type="button"
                onClick={() => setListingTypeId("gold_pro")}
                className="flex-1 rounded px-3 text-sm font-semibold"
                style={{ background: listingTypeId === "gold_pro" ? "var(--ink)" : "transparent", color: listingTypeId === "gold_pro" ? "var(--panel)" : "var(--muted)" }}
              >
                Premium
              </button>
            </div>
          </div>

          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Frete para comprador
              <Select className="mt-1 h-9 w-full" value={buyerFreeShipping ? "gratis" : "pago"} onChange={(e) => setBuyerFreeShipping(e.target.value === "gratis")}>
                <option value="pago">Pago pelo comprador</option>
                <option value="gratis">Frete grátis</option>
              </Select>
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Margem % desejada
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={marginPercent} onChange={(e) => setMarginPercent(e.target.value)} placeholder="20" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Imposto %
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={taxPercent} onChange={(e) => setTaxPercent(e.target.value)} placeholder="0" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Encargo extra %
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={extraPercent} onChange={(e) => setExtraPercent(e.target.value)} placeholder="0" />
            </label>
            <label className="text-xs font-medium" style={{ color: "var(--muted)" }}>
              Encargo extra R$
              <Input className="mt-1 h-9 w-full tabular-nums" inputMode="decimal" value={extraFixedFee} onChange={(e) => setExtraFixedFee(e.target.value)} placeholder="0" />
            </label>
          </div>

          <Button className="mt-4" onClick={simulate} disabled={simulating}>
            {simulating ? <Loader2 size={16} className="animate-spin" /> : null}
            {simulating ? "Simulando..." : "Simular"}
          </Button>

          {error && <p className="mt-3 text-sm" style={{ color: "var(--danger)" }} role="alert">{error}</p>}

          {scenario && metadata && (
            <div className="mt-4 border p-4" style={{ borderColor: scenario.quoteConfidence === "unavailable" ? "var(--warn)" : "var(--ok)" }}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold" style={{ color: "var(--ink)" }}>
                  {listingTypePresentation(scenario.listingTypeId).label}
                </span>
                <span className="text-xs" style={{ color: "var(--muted)" }}>{metadata.source}</span>
              </div>
              {scenario.netProfit != null ? (
                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {salePriceField}
                  <div>
                    <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Comissão ML</p>
                    <p className="mt-1 tabular-nums font-medium" style={{ color: "var(--ink)" }}>
                      {feeLabel(scenario.saleFeeAmount, scenario.percentageFee, scenario.fixedFeeAmount)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Custo dos Envios ML</p>
                    <p className="mt-1 tabular-nums font-medium" style={{ color: "var(--ink)" }}>{money(scenario.shippingCostAmount)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Você recebe</p>
                    <p className="mt-1 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{money(scenario.netReceivable)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Lucro líquido</p>
                    <p className="mt-1 tabular-nums font-semibold" style={{ color: profitTone(scenario.netProfit) }}>{money(scenario.netProfit)}</p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Margem</p>
                    <p className="mt-1 tabular-nums font-semibold" style={{ color: profitTone(scenario.netProfit) }}>{percent(scenario.netMarginPercent)}</p>
                  </div>
                </div>
              ) : (
                <>
                  <div className="mt-4 max-w-xs">{salePriceField}</div>
                  <p className="mt-3 text-sm" style={{ color: "var(--warn)" }}>
                    Cotação indisponível: {unavailableScenarioMessage(scenario.missingContext)}
                  </p>
                </>
              )}
              <p className="mt-3 text-xs" style={{ color: "var(--muted)" }}>
                Peso faturável: {metadata.weight} · Desconto de frete: {metadata.discount}
              </p>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
