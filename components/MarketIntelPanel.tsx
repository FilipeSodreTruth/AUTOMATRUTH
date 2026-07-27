"use client";

import { useEffect, useState } from "react";
import { BarChart3, Percent, Truck } from "lucide-react";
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
    reputation: string | null;
    cost: number | null;
    billableWeightG: number | null;
    buyerShippingStatus: string;
    mandatory: boolean;
    quoteSource: string | null;
    quotedAt: string | null;
  } | null;
  shippingMessage?: string | null;
};

export function MarketIntelPanel({ productId }: { productId: string }) {
  const [data, setData] = useState<Market | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetch(`/api/products/${productId}/market`)
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body.ok) throw new Error(body.error || "Falha ao carregar inteligencia de mercado.");
        if (active) {
          setData(body);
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
        <FeeBreakdown
          price={price}
          fees={data.fees ?? { classico: null, premium: null }}
          shipping={data.shipping ?? null}
          shippingMessage={data.shippingMessage ?? null}
        />
      </div>
    </Shell>
  );
}

function FeeBreakdown({
  price,
  fees,
  shipping,
  shippingMessage
}: {
  price: number | null;
  fees: { classico: Fee; premium: Fee };
  shipping: NonNullable<Market["shipping"]> | null;
  shippingMessage: string | null;
}) {
  return (
    <div className="space-y-3">
      {/* Snapshot oficial de envio */}
      <div className="rounded-card bg-[color:var(--panel-inset)] p-2.5">
        <div className="flex items-center gap-2 text-xs font-medium text-[color:var(--ink)]">
          <Truck size={14} className="text-[color:var(--muted)]" />
          Cotacao oficial de envio
        </div>
        {shipping ? (
          <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-xs sm:grid-cols-3">
            <SnapshotValue label="Custo" value={money(shipping.cost)} />
            <SnapshotValue label="Reputacao" value={reputationLabel(shipping.reputation)} />
            <SnapshotValue label="Peso faturavel" value={shipping.billableWeightG == null ? "Indisponivel" : `${shipping.billableWeightG} g`} />
            <SnapshotValue label="Frete do comprador" value={buyerShippingLabel(shipping.buyerShippingStatus, shipping.mandatory)} />
            <SnapshotValue label="Fonte" value={quoteSourceLabel(shipping.quoteSource)} />
            <SnapshotValue label="Cotado em" value={quoteTimeLabel(shipping.quotedAt)} />
          </dl>
        ) : (
          <p className="mt-2 text-xs text-[color:var(--warn)]">
            {shippingMessage || "Gere a precificacao do produto para obter uma cotacao oficial de envio."}
          </p>
        )}
      </div>

      {/* Classico vs Premium */}
      <div className="grid grid-cols-2 gap-2">
        <FeeColumn label="Classico" sub="sem parcelamento" fee={fees.classico} price={price} />
        <FeeColumn label="Premium" sub="12x sem juros" fee={fees.premium} price={price} />
      </div>

      <p className="text-[11px] text-[color:var(--muted)]">
        Comissao consultada na API do Mercado Livre. O custo de envio e somente leitura e vem do ultimo snapshot da precificacao oficial; dados indisponiveis nao sao estimados localmente.
      </p>
    </div>
  );
}

function FeeColumn({ label, sub, fee, price }: { label: string; sub: string; fee: Fee; price: number | null }) {
  const receivableBeforeShipping = fee && price != null ? Number((price - fee.commission).toFixed(2)) : null;
  return (
    <div className="rounded-card border border-[color:var(--line)] p-2.5">
      <p className="text-xs font-bold text-[color:var(--ink)]">{label} <span className="font-normal text-[color:var(--muted)]">· {sub}</span></p>
      {fee ? (
        <>
          <p className="mt-1 text-xs text-[color:var(--muted)]">
            Comissao {money(fee.commission)}{fee.percentage != null ? ` (${fee.percentage}%)` : ""}
          </p>
          <p className="mt-1 text-sm">
            Antes do envio <span className="font-bold text-[color:var(--ok)]">{money(receivableBeforeShipping)}</span>
          </p>
        </>
      ) : (
        <p className="mt-1 text-xs text-[color:var(--muted)]">indisponível</p>
      )}
    </div>
  );
}

function SnapshotValue({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-[10px] uppercase tracking-wide text-[color:var(--muted)]">{label}</dt>
      <dd className="mt-0.5 font-medium text-[color:var(--ink)]">{value}</dd>
    </div>
  );
}

function reputationLabel(value: string | null) {
  if (value === "verde") return "Verde";
  if (value === "amarelo") return "Amarela";
  if (value === "laranja_vermelho") return "Laranja / vermelha";
  return "Nao informada";
}

function buyerShippingLabel(status: string, mandatory: boolean) {
  if (mandatory) return "Gratis obrigatorio";
  if (status === "free") return "Gratis";
  if (status === "paid_by_buyer") return "Pago pelo comprador";
  return "Nao informado";
}

function quoteSourceLabel(source: string | null) {
  if (source === "official_api") return "API oficial";
  if (source === "official_api_cache") return "API oficial (cache)";
  return source || "Indisponivel";
}

function quoteTimeLabel(value: string | null) {
  if (!value) return "Indisponivel";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Indisponivel" : date.toLocaleString("pt-BR");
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
