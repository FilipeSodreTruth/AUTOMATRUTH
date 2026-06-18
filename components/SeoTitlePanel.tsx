"use client";

import { useEffect, useState } from "react";
import { Check, Search, Tag } from "lucide-react";
import { Card } from "@/components/ui";

type Seo = {
  ok: boolean;
  hasCategory: boolean;
  currentTitle: string;
  titleLength: number;
  trends: Array<{ term: string; present: boolean }>;
  keyAttributes: Array<{ name: string; value: string; present: boolean }>;
  suggestions: string[];
};

export function SeoTitlePanel({ productId }: { productId: string }) {
  const [data, setData] = useState<Seo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch(`/api/products/${productId}/seo`)
      .then(async (response) => {
        const body = await response.json().catch(() => ({}));
        if (!response.ok || !body.ok) throw new Error(body.error || "Falha ao carregar SEO.");
        if (active) setData(body);
      })
      .catch((err) => active && setError(err instanceof Error ? err.message : "Falha ao carregar."))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [productId]);

  if (loading) return <Shell><p className="text-sm text-slate-500">Carregando SEO do titulo...</p></Shell>;
  if (error || !data) return <Shell><p className="text-sm text-amber-700">{error || "Sem dados."}</p></Shell>;
  if (!data.hasCategory) {
    return <Shell><p className="text-sm text-slate-500">Confirme um anuncio do Mercado Livre para ver as buscas da categoria.</p></Shell>;
  }

  const covered = data.trends.filter((t) => t.present).length;

  return (
    <Shell>
      <div className="rounded-md bg-slate-50 px-3 py-2 text-xs">
        <span className="text-slate-500">Titulo atual ({data.titleLength}/60):</span> <span className="font-medium text-slate-800">{data.currentTitle || "(sem titulo)"}</span>
      </div>

      {data.keyAttributes.length > 0 && (
        <div>
          <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-slate-800">
            <Tag size={14} className="text-slate-500" /> Atributos no titulo
          </div>
          <div className="flex flex-wrap gap-1.5">
            {data.keyAttributes.map((attr) => (
              <Chip key={attr.name} label={`${attr.value}`} present={attr.present} />
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="mb-1.5 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Search size={14} className="text-slate-500" /> Buscas em alta na categoria
          <span className="font-normal text-slate-400">· {covered}/{data.trends.length} no seu titulo</span>
        </div>
        {data.trends.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {data.trends.map((trend) => (
              <Chip key={trend.term} label={trend.term} present={trend.present} />
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-500">Sem termos em alta para esta categoria.</p>
        )}
      </div>

      {data.suggestions.length > 0 && (
        <p className="rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
          Considere incluir no titulo: <b>{data.suggestions.join(", ")}</b> (sem repetir nem ultrapassar 60 caracteres).
        </p>
      )}
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <section className="space-y-3 rounded-lg border border-slate-200 bg-white p-4">
      <h2 className="text-base font-semibold">SEO do titulo (Mercado Livre)</h2>
      {children}
    </section>
  );
}

function Chip({ label, present }: { label: string; present: boolean }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ${
        present ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
      }`}
    >
      {present && <Check size={11} />}
      {label}
    </span>
  );
}
