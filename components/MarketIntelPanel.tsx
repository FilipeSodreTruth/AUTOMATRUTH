"use client";

import { useEffect, useMemo, useState } from "react";
import { BarChart3, Percent, Truck } from "lucide-react";
import { Input } from "@/components/ui";
import { money } from "@/lib/utils";

type Fee = { commission: number; percentage: number | null } | null;
type Market = {
  ok: boolean;
  hasMatch: boolean;
  candidateTitle?: string | null;
  categoryName?: string | null;
  price?: number | null;
  pricing?: {
    count: number;
    min: number | null;
    max: number | null;
    median: number | null;
    freeShippingCount: number;
    samples: Array<{ price: number; freeShipping: boolean }>;
  } | null;
  fees?: { classico: Fee; premium: Fee } | null;
  shipping?: {
    threshold: number;
    mandatory: boolean;
    weightKg: number | null;
    chargeableKg: number | null;
    reputation: string;
    cost: number | null;
    hasWeight: boolean;
  } | null;
};

export function MarketIntelPanel({ productId }: { productId: string }) {
  const [data, setData] = useState<Market | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shippingInput, setShippingInput] = useState("");
  const [offerFreeShipping, setOfferFreeShipping] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/products/${productId}/market`)
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body.ok) throw new Error(body.error || "Falha ao carregar inteligencia de mercado.");
        if (active) {
          setData(body);
          if (body.shipping?.cost != null) setShippingInput(String(body.shipping.cost));
          setOfferFreeShipping(Boolean(body.shipping?.mandatory));
        }
      })
      .catch((err) => active && setError(err instanceof Error ? err.message : "Falha ao carregar."))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [productId]);

  if (loading) {
    return <Shell><p className="text-sm text-[color:var(--muted)]">Carregando dados do Mercado Livre...</p></Shell>;
  }
  if (error || !data) {
    return <Shell><p className="text-sm text-[color:var(--warn)]">{error || "Sem dados."}</p></Shell>;
  }
  if (!data.hasMatch) {
    return <Shell><p className="text-sm text-[color:var(--muted)]">Confirme um anúncio do Mercado Livre para ver preço de concorrentes, comissão e atributos.</p></Shell>;
  }

  const price = data.price ?? null;
  const median = data.pricing?.median ?? null;
  const position =
    price != null && median != null
      ? price > median * 1.02
        ? { label: "acima da mediana", tone: "text-[color:var(--danger)]" }
        : price < median * 0.98
          ? { label: "abaixo da mediana", tone: "text-[color:var(--ok)]" }
          : { label: "na mediana", tone: "text-[color:var(--muted)]" }
      : null;

  return (
    <Shell>
      {/* Preco de concorrentes */}
      <div>
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[color:var(--ink)]">
          <BarChart3 size={15} className="text-[color:var(--muted)]" /> Preco de concorrentes
          {data.categoryName && <span className="font-normal text-[color:var(--muted)]">· {data.categoryName}</span>}
        </div>
        {data.pricing && data.pricing.count > 0 ? (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              <Stat label="Menor" value={money(data.pricing.min)} tone="text-[color:var(--ok)]" />
              <Stat label="Mediana" value={money(data.pricing.median)} />
              <Stat label="Maior" value={money(data.pricing.max)} />
            </div>
            <p className="mt-2 text-xs text-[color:var(--muted)]">
              {data.pricing.count} anuncio(s){data.pricing.freeShippingCount > 0 ? ` · ${data.pricing.freeShippingCount} com frete gratis` : ""}
              {price != null && position && (
                <> · seu preco {money(price)} <span className={position.tone}>({position.label})</span></>
              )}
            </p>
          </>
        ) : (
          <p className="text-xs text-[color:var(--muted)]">Nenhum anúncio concorrente neste produto de catálogo.</p>
        )}
      </div>

      {/* Comissao + frete + valor a receber (Classico vs Premium) */}
      <div className="border-t border-[color:var(--line)] pt-3">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-[color:var(--ink)]">
          <Percent size={15} className="text-[color:var(--muted)]" /> Comissão e valor a receber
        </div>
        {data.fees?.classico || data.fees?.premium ? (
          <FeeBreakdown
            price={price}
            fees={data.fees}
            shipping={data.shipping ?? null}
            shippingInput={shippingInput}
            onShippingInput={setShippingInput}
            offerFreeShipping={offerFreeShipping}
            onToggleFreeShipping={setOfferFreeShipping}
          />
        ) : (
          <p className="text-xs text-[color:var(--muted)]">Sem preço ou categoria para calcular a comissão.</p>
        )}
      </div>
    </Shell>
  );
}

function FeeBreakdown({
  price,
  fees,
  shipping,
  shippingInput,
  onShippingInput,
  offerFreeShipping,
  onToggleFreeShipping
}: {
  price: number | null;
  fees: { classico: Fee; premium: Fee };
  shipping: NonNullable<Market["shipping"]> | null;
  shippingInput: string;
  onShippingInput: (value: string) => void;
  offerFreeShipping: boolean;
  onToggleFreeShipping: (value: boolean) => void;
}) {
  const mandatory = Boolean(shipping?.mandatory);
  const applyShipping = mandatory || offerFreeShipping;
  const shippingCost = useMemo(() => {
    const value = Number(shippingInput.replace(",", "."));
    return Number.isFinite(value) && value > 0 ? value : 0;
  }, [shippingInput]);

  const net = (fee: Fee) => {
    if (!fee || price == null) return null;
    return Number((price - fee.commission - (applyShipping ? shippingCost : 0)).toFixed(2));
  };

  return (
    <div className="space-y-3">
      {/* Controle de frete */}
      <div className="rounded-card bg-[color:var(--panel-inset)] p-2.5">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Truck size={14} className="text-[color:var(--muted)]" />
          {mandatory ? (
            <span className="font-medium text-[color:var(--warn)]">Frete gratis OBRIGATORIO (preco ≥ R$ {shipping?.threshold}) - voce paga o custo de envio</span>
          ) : (
            <label className="inline-flex items-center gap-1.5 font-medium text-[color:var(--ink)]">
              <input type="checkbox" checked={offerFreeShipping} onChange={(event) => onToggleFreeShipping(event.target.checked)} />
              Oferecer frete gratis? (abaixo de R$ {shipping?.threshold} e opcional)
            </label>
          )}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <span className="text-xs text-[color:var(--muted)]">Custo de envio (você paga) R$</span>
          <Input
            value={shippingInput}
            onChange={(event) => onShippingInput(event.target.value)}
            disabled={!applyShipping}
            inputMode="decimal"
            className="h-8 w-24 px-2 text-sm disabled:opacity-50"
          />
          {shipping?.hasWeight ? (
            <span className="text-[11px] text-[color:var(--ok)]">tabela ML · {shipping.chargeableKg} kg{shipping.weightKg != null && shipping.weightKg !== shipping.chargeableKg ? " (cubado)" : ""} · reputacao {shipping.reputation}</span>
          ) : (
            <span className="text-[11px] text-[color:var(--warn)]">sem peso na planilha — informe o custo</span>
          )}
        </div>
      </div>

      {/* Classico vs Premium */}
      <div className="grid grid-cols-2 gap-2">
        <FeeColumn label="Classico" sub="sem parcelamento" fee={fees.classico} net={net(fees.classico)} />
        <FeeColumn label="Premium" sub="12x sem juros" fee={fees.premium} net={net(fees.premium)} />
      </div>

      <p className="text-[11px] text-[color:var(--muted)]">
        Comissao real da API do ML (varia por categoria). Custo de envio = TABELA oficial do ML de frete gratis (por peso x faixa de preco x reputacao), o que o VENDEDOR paga - nao e frete por CEP. Reputacao verde por padrao; ajustavel. Produto e impostos nao incluidos.
      </p>
    </div>
  );
}

function FeeColumn({ label, sub, fee, net }: { label: string; sub: string; fee: Fee; net: number | null }) {
  return (
    <div className="rounded-card border border-[color:var(--line)] p-2.5">
      <p className="text-xs font-bold text-[color:var(--ink)]">{label} <span className="font-normal text-[color:var(--muted)]">· {sub}</span></p>
      {fee ? (
        <>
          <p className="mt-1 text-xs text-[color:var(--muted)]">
            Comissao {money(fee.commission)}{fee.percentage != null ? ` (${fee.percentage}%)` : ""}
          </p>
          <p className="mt-1 text-sm">
            Recebe <span className="font-bold text-[color:var(--ok)]">{money(net)}</span>
          </p>
        </>
      ) : (
        <p className="mt-1 text-xs text-[color:var(--muted)]">indisponível</p>
      )}
    </div>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-card border border-[color:var(--line)] bg-[color:var(--panel)] p-4">
      <h2 className="text-base font-semibold">Inteligencia de mercado (Mercado Livre)</h2>
      {children}
    </section>
  );
}

function Stat({ label, value, tone = "text-[color:var(--ink)]" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-card bg-[color:var(--panel-inset)] py-2">
      <p className="text-[10px] uppercase tracking-wide text-[color:var(--muted)]">{label}</p>
      <p className={`text-sm font-bold ${tone}`}>{value}</p>
    </div>
  );
}
