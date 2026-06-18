"use client";

import { useState } from "react";
import { Check, ChevronDown, ChevronRight, Copy, ExternalLink, ImageOff, PiggyBank, Truck } from "lucide-react";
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
  kind?: "catalog" | "seller";
  catalogProductId?: string | null;
  categoryId?: string | null;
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

type FeeNet = { commission: number; percentage: number | null; net: number | null } | null;
type Opportunity = { price: number; shippingApplies: boolean; shippingCost: number | null; classico: FeeNet; premium: FeeNet };

const LISTING_TYPE_LABELS: Record<string, string> = { gold_pro: "Premium", gold_special: "Classico", gold: "Ouro" };

export function RankingProductCard({ item, position }: { item: RankingItem; position: number }) {
  const [copied, setCopied] = useState(false);
  const [showListings, setShowListings] = useState(false);
  const [opp, setOpp] = useState<Opportunity | null>(null);
  const [oppLoading, setOppLoading] = useState(false);
  const [oppError, setOppError] = useState<string | null>(null);
  const listings = (item.listings ?? []).filter((listing) => listing.permalink);

  async function calcOpportunity() {
    if (!item.categoryId || item.priceMedian == null) return;
    setOppLoading(true);
    setOppError(null);
    try {
      const response = await fetch("/api/ranking/opportunity", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ categoryId: item.categoryId, price: item.priceMedian, itemIds: (item.listings ?? []).map((l) => l.itemId).filter(Boolean) })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao calcular.");
      setOpp(data);
    } catch (err) {
      setOppError(err instanceof Error ? err.message : "Falha ao calcular.");
    } finally {
      setOppLoading(false);
    }
  }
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
        {item.kind === "seller" && (
          <p className="mt-1 text-[11px] text-slate-400">Produto de vendedor (sem pagina de catalogo) — o ML nao expoe preco/concorrentes/link deste tipo.</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            onClick={copyReference}
            className="inline-flex items-center gap-1 rounded-md bg-slate-900 px-3 py-2 text-xs font-medium text-white hover:bg-slate-800"
          >
            {copied ? <><Check size={14} /> Copiado</> : <><Copy size={14} /> Copiar referencia</>}
          </button>
          {item.permalink ? (
            <a className="inline-flex items-center gap-1 rounded-md border px-3 py-2 text-xs font-medium hover:bg-slate-50" href={item.permalink} target="_blank" rel="noreferrer">
              <ExternalLink size={14} /> Ver no ML
            </a>
          ) : (
            <a
              className="inline-flex items-center gap-1 rounded-md border px-3 py-2 text-xs font-medium hover:bg-slate-50"
              href={`https://lista.mercadolivre.com.br/${encodeURIComponent((name || "").trim().replace(/\s+/g, "-"))}`}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={14} /> Buscar no ML
            </a>
          )}
        </div>

        {/* Oportunidade: quanto sobra depois das taxas do ML */}
        {item.categoryId && item.priceMedian != null && (
          <div className="mt-3 border-t border-slate-100 pt-2">
            {!opp && !oppLoading && (
              <button onClick={calcOpportunity} className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-900">
                <PiggyBank size={14} /> Quanto sobra? (taxas do ML)
              </button>
            )}
            {oppLoading && <p className="text-xs text-slate-500">Calculando taxas e custo de envio...</p>}
            {oppError && <p className="text-xs text-red-600">{oppError}</p>}
            {opp && (
              <div className="text-xs">
                <p className="text-slate-500">
                  Vendendo a {money(opp.price)}, depois das taxas do ML voce fica com
                  {opp.shippingApplies && opp.shippingCost != null ? ` (envio ${money(opp.shippingCost)})` : ""}:
                </p>
                <div className="mt-1 flex gap-3">
                  <span>Classico <b className="text-emerald-700">{money(opp.classico?.net)}</b> <span className="text-slate-400">({opp.classico?.percentage}%)</span></span>
                  <span>Premium <b className="text-emerald-700">{money(opp.premium?.net)}</b> <span className="text-slate-400">({opp.premium?.percentage}%)</span></span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">Esse e o espaco p/ seu CUSTO + lucro. {item.sellers ?? 0} concorrente(s).</p>
              </div>
            )}
          </div>
        )}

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
