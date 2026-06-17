"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, BarChart3, CheckCircle2, Percent, Tag } from "lucide-react";
import { money } from "@/lib/utils";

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
  fee?: { saleFeeAmount: number; percentage: number | null; netReceived: number | null } | null;
  attributes?: Array<{ id: string; name: string; present: boolean }>;
  attributesMissing?: string[];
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
        if (active) setData(body);
      })
      .catch((err) => active && setError(err instanceof Error ? err.message : "Falha ao carregar."))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [productId]);

  if (loading) {
    return <Shell><p className="text-sm text-slate-500">Carregando dados do Mercado Livre...</p></Shell>;
  }
  if (error || !data) {
    return <Shell><p className="text-sm text-amber-700">{error || "Sem dados."}</p></Shell>;
  }
  if (!data.hasMatch) {
    return <Shell><p className="text-sm text-slate-500">Confirme um anuncio do Mercado Livre para ver preco de concorrentes, comissao e atributos.</p></Shell>;
  }

  const price = data.price ?? null;
  const median = data.pricing?.median ?? null;
  const position =
    price != null && median != null
      ? price > median * 1.02
        ? { label: "acima da mediana", tone: "text-red-600" }
        : price < median * 0.98
          ? { label: "abaixo da mediana", tone: "text-emerald-700" }
          : { label: "na mediana", tone: "text-slate-600" }
      : null;

  return (
    <Shell>
      {/* Preco de concorrentes */}
      <div>
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <BarChart3 size={15} className="text-slate-500" /> Preco de concorrentes
          {data.categoryName && <span className="font-normal text-slate-400">· {data.categoryName}</span>}
        </div>
        {data.pricing && data.pricing.count > 0 ? (
          <>
            <div className="grid grid-cols-3 gap-2 text-center">
              <Stat label="Menor" value={money(data.pricing.min)} tone="text-emerald-700" />
              <Stat label="Mediana" value={money(data.pricing.median)} />
              <Stat label="Maior" value={money(data.pricing.max)} />
            </div>
            <p className="mt-2 text-xs text-slate-500">
              {data.pricing.count} anuncio(s){data.pricing.freeShippingCount > 0 ? ` · ${data.pricing.freeShippingCount} com frete gratis` : ""}
              {price != null && position && (
                <> · seu preco {money(price)} <span className={position.tone}>({position.label})</span></>
              )}
            </p>
          </>
        ) : (
          <p className="text-xs text-slate-500">Nenhum anuncio concorrente neste produto de catalogo.</p>
        )}
      </div>

      {/* Comissao / liquido */}
      <div className="border-t border-slate-100 pt-3">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Percent size={15} className="text-slate-500" /> Comissao do Mercado Livre
        </div>
        {data.fee ? (
          <p className="text-sm text-slate-700">
            Comissao <span className="font-semibold">{money(data.fee.saleFeeAmount)}</span>
            {data.fee.percentage != null && <span className="text-slate-500"> ({data.fee.percentage}%)</span>}
            {data.fee.netReceived != null && (
              <> · voce recebe <span className="font-semibold text-emerald-700">{money(data.fee.netReceived)}</span></>
            )}
          </p>
        ) : (
          <p className="text-xs text-slate-500">Sem preco ou categoria para calcular a comissao.</p>
        )}
        <p className="mt-1 text-xs text-slate-400">Tarifa Classico, sem custo de frete. Custo do produto nao incluido.</p>
      </div>

      {/* Atributos obrigatorios */}
      <div className="border-t border-slate-100 pt-3">
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Tag size={15} className="text-slate-500" /> Atributos obrigatorios da categoria
        </div>
        {data.attributes && data.attributes.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {data.attributes.map((attr) => (
              <span
                key={attr.id}
                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
                  attr.present ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                }`}
              >
                {attr.present ? <CheckCircle2 size={12} /> : <AlertTriangle size={12} />}
                {attr.name}
              </span>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500">Sem atributos obrigatorios listados para esta categoria.</p>
        )}
        {data.attributesMissing && data.attributesMissing.length > 0 && (
          <p className="mt-2 text-xs text-amber-700">Falta preencher: {data.attributesMissing.join(", ")}.</p>
        )}
      </div>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="text-base font-semibold">Inteligencia de mercado (Mercado Livre)</h2>
      {children}
    </section>
  );
}

function Stat({ label, value, tone = "text-slate-900" }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-md bg-slate-50 py-2">
      <p className="text-[10px] uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`text-sm font-bold ${tone}`}>{value}</p>
    </div>
  );
}
