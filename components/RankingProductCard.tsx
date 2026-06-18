"use client";

import { useState } from "react";
import { Check, ChevronDown, ChevronRight, Copy, ExternalLink, ImageOff, Truck } from "lucide-react";
import { Card } from "@/components/ui";
import { money } from "@/lib/utils";

type RankingListing = {
  itemId?: string | null;
  price?: number;
  freeShipping?: boolean;
  listingType?: string | null;
  permalink?: string | null;
};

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
  listings?: RankingListing[];
};

const LISTING_TYPE_LABELS: Record<string, string> = { gold_pro: "Premium", gold_special: "Classico", gold: "Ouro" };

export function RankingProductCard({ item, position }: { item: RankingItem; position: number }) {
  const [copied, setCopied] = useState(false);
  const [showListings, setShowListings] = useState(false);
  const listings = (item.listings ?? []).filter((listing) => listing.permalink);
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

        {listings.length > 0 && (
          <div className="mt-3 border-t border-slate-100 pt-2">
            <button
              onClick={() => setShowListings((value) => !value)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-slate-900"
            >
              {showListings ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
              Ver {listings.length} anuncio(s)
            </button>
            {showListings && (
              <ul className="mt-2 space-y-1">
                {listings.map((listing, index) => (
                  <li key={listing.itemId ?? index}>
                    <a
                      href={listing.permalink ?? "#"}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-center gap-2 rounded-md px-2 py-1 text-xs hover:bg-slate-50"
                    >
                      <span className="font-semibold text-slate-900">{money(listing.price ?? null)}</span>
                      {listing.freeShipping && <Truck size={12} className="text-emerald-600" />}
                      {listing.listingType && (
                        <span className="text-[10px] text-slate-400">{LISTING_TYPE_LABELS[listing.listingType] ?? listing.listingType}</span>
                      )}
                      <ExternalLink size={12} className="ml-auto text-slate-400" />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Card>
  );
}
