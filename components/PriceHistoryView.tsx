"use client";

import { useEffect, useState } from "react";
import { TrendingDown, TrendingUp, Minus } from "lucide-react";
import { Card } from "@/components/ui";
import { money, shortDate } from "@/lib/utils";

type Point = { day: string; min: number; median: number | null; count: number };
type HistoryProduct = {
  id: string;
  name: string;
  sku: string | null;
  catalogProductId: string | null;
  lastVerifiedAt: string | null;
  captures: number;
  points: Point[];
  latestMedian: number | null;
  changePct: number | null;
};

export function PriceHistoryView() {
  const [products, setProducts] = useState<HistoryProduct[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/pricing/history")
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao carregar historico.");
        if (active) setProducts(data.products ?? []);
      })
      .catch((err) => active && setError(err instanceof Error ? err.message : "Falha ao carregar."))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <Card className="p-8 text-center text-sm text-slate-500">Carregando historico...</Card>;
  if (error) return <Card className="p-6 text-center text-sm text-red-600">{error}</Card>;
  if (!products.length) {
    return (
      <Card className="p-8 text-center text-sm text-slate-500">
        Nenhum historico ainda. O preco dos concorrentes e gravado a cada rodada de precificacao - rode uma precificacao para comecar a acumular a tendencia.
      </Card>
    );
  }

  return (
    <div className="grid gap-3">
      {products.map((product) => (
        <Card key={product.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-slate-900">{product.name}</p>
            <p className="mt-0.5 text-xs text-slate-500">
              {product.sku ? `SKU ${product.sku} · ` : ""}
              {product.captures} captura(s)
              {product.lastVerifiedAt ? ` · ultima ${shortDate(product.lastVerifiedAt)}` : ""}
            </p>
          </div>
          <Sparkline points={product.points} />
          <div className="text-right">
            <p className="text-sm font-bold text-slate-900">{money(product.latestMedian)}</p>
            <Trend changePct={product.changePct} />
          </div>
        </Card>
      ))}
    </div>
  );
}

function Trend({ changePct }: { changePct: number | null }) {
  if (changePct == null) return <p className="text-xs text-slate-400">sem variacao</p>;
  if (Math.abs(changePct) < 0.1) {
    return <p className="inline-flex items-center gap-1 text-xs text-slate-500"><Minus size={12} /> estavel</p>;
  }
  const up = changePct > 0;
  return (
    <p className={`inline-flex items-center gap-1 text-xs font-medium ${up ? "text-red-600" : "text-emerald-700"}`}>
      {up ? <TrendingUp size={12} /> : <TrendingDown size={12} />}
      {up ? "+" : ""}{changePct}%
    </p>
  );
}

// Sparkline simples da mediana ao longo das capturas.
function Sparkline({ points }: { points: Point[] }) {
  const values = points.map((p) => p.median).filter((v): v is number => v != null);
  if (values.length < 2) return <div className="w-32 text-center text-xs text-slate-400">1 ponto</div>;
  const w = 128;
  const h = 32;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const coords = values.map((v, index) => {
    const x = (index / (values.length - 1)) * (w - 4) + 2;
    const y = h - 2 - ((v - min) / span) * (h - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg width={w} height={h} className="shrink-0">
      <polyline points={coords.join(" ")} fill="none" stroke="#0f172a" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
