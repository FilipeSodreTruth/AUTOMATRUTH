"use client";

import { useEffect, useState } from "react";
import { Columns2 } from "lucide-react";
import { MarketplaceLogo, type PricingMarketplace } from "@/components/PricingMarketplaceTabs";
import { markets } from "@/lib/portal-pricing";
import { money } from "@/lib/utils";

type ComparisonRow = {
  market: PricingMarketplace;
  listing: string | null;
  date: string | null;
  price: number | null;
  profit: number | null;
  margin: number | null;
  target: number | null;
  changed: boolean;
  reason?: string;
};
type Comparison = { cost: number | null; rows: ComparisonRow[] };

const numberFormat = new Intl.NumberFormat("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateFormat = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo" });
const percent = (value: number | null) => value == null ? "—" : numberFormat.format(value) + "%";

export function CompareButton({ name, open, toggle }: { name: string; open: boolean; toggle: () => void }) {
  return (
    <button type="button" aria-label={`Comparar plataformas de ${name}`} aria-expanded={open} onClick={toggle}
      className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors hover:bg-[var(--panel-inset)]"
      style={{ borderColor: open ? "var(--accent)" : "var(--line)", color: open ? "var(--accent)" : "var(--ink)" }}>
      <Columns2 size={14} />Comparar
    </button>
  );
}

export function PriceComparison({ productId }: { productId: string }) {
  const [data, setData] = useState<Comparison | "error" | null>(null);
  const [attempt, retry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setData(null);
    async function load() {
      try {
        const response = await fetch(`/api/pricing/products/${encodeURIComponent(productId)}/comparison`, {
          signal: controller.signal, cache: "no-store"
        });
        const body = await response.json();
        if (!response.ok || !body?.ok || !Array.isArray(body.rows)) throw new Error();
        if (!controller.signal.aborted) setData(body);
      } catch {
        if (!controller.signal.aborted) setData("error");
      }
    }
    void load();
    return () => controller.abort();
  }, [productId, attempt]);

  if (data === "error") return (
    <p className="mt-3 text-sm" role="alert">
      Não foi possível carregar os preços.{" "}
      <button type="button" className="focus-ring underline" onClick={() => retry(n => n + 1)}>Tentar novamente</button>
    </p>
  );
  if (!data) return <p className="mt-3 text-sm" role="status">Consultando preços salvos…</p>;
  return (
    <section aria-label="Comparação de plataformas" className="mt-3 rounded-md border border-[var(--line)] bg-[var(--panel-inset)] p-3 sm:p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-1 text-sm">
        <h3 className="font-semibold">Preços por plataforma</h3>
        <span className="text-xs text-[var(--muted)]">Custo atual {data.cost == null ? "—" : money(data.cost)}</span>
      </div>
      <p className="mb-3 mt-1 text-xs text-[var(--muted)]">Última precificação salva em cada plataforma. Não inclui edições em aberto nem simulações de afiliados.</p>
      {data.rows.map(row => <MarketRow key={row.market} row={row} />)}
      {data.rows.some(row => row.changed) && (
        <p className="mt-2 text-xs text-[var(--warn)]">Custo atualizado desde a precificação. Lucro e margem usam o custo atual. Recalcule os preços para aplicar a meta.</p>
      )}
    </section>
  );
}

function MarketRow({ row }: { row: ComparisonRow }) {
  const below = row.margin != null && row.target != null && row.margin < row.target;
  const loss = row.profit != null && row.profit < 0;
  const status = row.reason ?? (loss ? "Prejuízo" : row.margin == null ? "Revisar" :
    row.target == null ? "Sem meta" : below ? "Abaixo da meta" : "Meta atingida");
  const tone = loss ? "var(--danger)" : below || row.reason ? "var(--warn)" :
    row.target == null || row.margin == null ? "var(--muted)" : "var(--ok)";
  const listing = row.listing === "gold_special" ? "Clássico" : row.listing === "gold_pro" ? "Premium" : null;

  return (
    <div className="grid items-center gap-2 border-t border-[var(--line-neutral)] py-3 lg:grid-cols-[1.3fr_3fr_1fr]">
      <div>
        <div className="flex items-center gap-2 text-sm font-medium"><MarketplaceLogo marketplace={row.market} />{markets[row.market]}</div>
        {row.date && <div className="mt-1 text-xs text-[var(--muted)]">{listing && listing + " · "}{dateFormat.format(new Date(row.date))}</div>}
      </div>
      <dl className="grid grid-cols-2 gap-2 text-sm tabular-nums sm:grid-cols-4">
        {[
          ["Preço", row.price == null ? "—" : money(row.price)],
          ["Lucro por venda", row.profit == null ? "—" : money(row.profit)],
          ["Margem líquida", percent(row.margin)],
          ["Meta", percent(row.target)]
        ].map(([title, value]) => (
          <div key={title}><dt className="text-xs text-[var(--muted)]">{title}</dt>
            <dd className="mt-0.5 font-medium">{value}</dd>
          </div>
        ))}
      </dl>
      <div className="text-xs font-semibold lg:text-right" style={{ color: tone }}>{status}</div>
    </div>
  );
}
