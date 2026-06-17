"use client";

import { useState } from "react";
import { Check, Copy, ExternalLink, ImageOff } from "lucide-react";
import { Card } from "@/components/ui";
import { money } from "@/lib/utils";

type RankingItem = {
  position?: number;
  catalogProductId?: string;
  name?: string;
  title?: string;
  brand?: string | null;
  imageUrl?: string | null;
  thumbnail?: string | null;
  permalink?: string | null;
  priceMin?: number | null;
  priceMedian?: number | null;
  priceMax?: number | null;
  sellers?: number;
};

export function RankingProductCard({ item, position }: { item: RankingItem; position: number }) {
  const [copied, setCopied] = useState(false);
  const name = item.name ?? item.title ?? "Produto sem titulo";
  const image = item.imageUrl ?? item.thumbnail ?? null;
  const median = item.priceMedian ?? null;
  const min = item.priceMin ?? null;
  const max = item.priceMax ?? null;

  async function copyReference() {
    const priceLabel = median != null ? `mediana ${money(median)}${min != null && max != null ? ` (${money(min)} a ${money(max)})` : ""}` : "sem preco";
    const ref = [name, item.brand ? `marca ${item.brand}` : null, priceLabel, item.permalink].filter(Boolean).join(" | ");
    try {
      await navigator.clipboard.writeText(ref);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <Card className="overflow-hidden">
      <div className="aspect-square bg-slate-100">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" className="h-full w-full object-contain" />
        ) : (
          <div className="flex h-full items-center justify-center"><ImageOff className="text-slate-400" /></div>
        )}
      </div>
      <div className="p-4">
        <p className="mb-2 text-xs font-bold text-slate-500">#{position}</p>
        <h3 className="line-clamp-2 text-sm font-semibold">{name}</h3>
        <p className="mt-2 text-sm font-medium">
          {median != null ? money(median) : "Sem preco"}
          {min != null && max != null && <span className="ml-1 text-xs font-normal text-slate-500">({money(min)}–{money(max)})</span>}
        </p>
        <p className="mt-1 text-xs text-slate-500">
          {item.brand ?? "-"}
          {item.sellers ? ` · ${item.sellers} anuncio(s)` : ""}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            onClick={copyReference}
            className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
          >
            {copied ? <><Check size={14} /> Copiado</> : <><Copy size={14} /> Copiar referencia</>}
          </button>
          {item.permalink && (
            <a className="inline-flex items-center gap-1 rounded-md border px-3 py-2 text-xs font-medium hover:bg-slate-50" href={item.permalink} target="_blank" rel="noreferrer">
              <ExternalLink size={14} /> Ver no ML
            </a>
          )}
        </div>
      </div>
    </Card>
  );
}
