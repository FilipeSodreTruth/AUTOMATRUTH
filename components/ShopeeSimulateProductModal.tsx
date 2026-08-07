"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button, Input, Select } from "@/components/ui";
import { money } from "@/lib/utils";

type SimulatedScenario = {
  priceCents: number;
  totalDeductionsCents: number;
  netReceivableCents: number;
  profitCents: number;
  marginBps: number;
};

function moneyFromCents(value: number) {
  return money(value / 100);
}

function percentFromBps(value: number) {
  return new Intl.NumberFormat("pt-BR", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(value / 10_000);
}

export function ShopeeSimulateProductModal({
  projectId,
  onClose
}: {
  projectId: string;
  onClose: () => void;
}) {
  const [productName, setProductName] = useState("");
  const [cost, setCost] = useState("");
  const [sellerType, setSellerType] = useState("");
  const [marginPercent, setMarginPercent] = useState("");
  const [taxPercent, setTaxPercent] = useState("");
  const [extraPercent, setExtraPercent] = useState("");
  const [extraFixedFee, setExtraFixedFee] = useState("");

  const [simulating, setSimulating] = useState(false);
  const [error, setError] = useState("");
  const [scenario, setScenario] = useState<SimulatedScenario | null>(null);

  const boxRef = useRef<HTMLDivElement | null>(null);
  const prevFocus = useRef<HTMLElement | null>(null);
  // Depois da primeira simulacao manual, trocar o tipo de vendedor recalcula
  // sozinho - mesmo comportamento do "Simular anuncio" existente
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

  async function simulate() {
    hasSimulatedOnce.current = true;
    setSimulating(true);
    setError("");
    setScenario(null);
    try {
      const response = await fetch(`/api/projects/${projectId}/simulate-shopee-price`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          cost,
          marginPercent,
          taxPercent,
          extraPercent,
          extraFixedFee,
          ...(sellerType ? { sellerType } : {})
        })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "Não foi possível simular o preço.");
      }
      setScenario(data.scenario);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Não foi possível simular o preço.");
    } finally {
      setSimulating(false);
    }
  }

  useEffect(() => {
    if (!hasSimulatedOnce.current) return;
    void simulate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sellerType]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "var(--overlay)" }}
      role="dialog"
      aria-modal="true"
      aria-label="Simular produto Shopee"
    >
      <div
        ref={boxRef}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-card border shadow-xl"
        style={{ borderColor: "var(--line)", background: "var(--panel)" }}
      >
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: "var(--line)" }}>
          <h3 className="text-lg font-semibold" style={{ color: "var(--ink)" }}>Simular produto — Shopee</h3>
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
              Tipo de vendedor
              <Select className="mt-1 h-9 w-full" value={sellerType} onChange={(e) => setSellerType(e.target.value)}>
                <option value="">Usar config. do projeto</option>
                <option value="cnpj">CNPJ</option>
                <option value="cpf_under_450">CPF até 450 pedidos em 90 dias</option>
                <option value="cpf_over_450">CPF acima de 450 pedidos em 90 dias</option>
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

          {scenario && (
            <div className="mt-4 border p-4" style={{ borderColor: "var(--ok)" }}>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Preço recomendado</p>
                  <p className="mt-1 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{moneyFromCents(scenario.priceCents)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Taxas</p>
                  <p className="mt-1 tabular-nums font-medium" style={{ color: "var(--ink)" }}>{moneyFromCents(scenario.totalDeductionsCents)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Você recebe</p>
                  <p className="mt-1 tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{moneyFromCents(scenario.netReceivableCents)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Lucro</p>
                  <p className="mt-1 tabular-nums font-semibold" style={{ color: scenario.profitCents <= 0 ? "var(--danger)" : "var(--ok)" }}>{moneyFromCents(scenario.profitCents)}</p>
                </div>
                <div>
                  <p className="text-[10px] uppercase" style={{ color: "var(--muted)" }}>Margem</p>
                  <p className="mt-1 tabular-nums font-semibold" style={{ color: scenario.profitCents <= 0 ? "var(--danger)" : "var(--ok)" }}>{percentFromBps(scenario.marginBps)}</p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
