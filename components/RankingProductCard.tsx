"use client";

import { useState } from "react";
import { Check, ChevronDown, ChevronRight, Copy, ExternalLink, ImageOff, PiggyBank, Truck } from "lucide-react";
import { Chip, Panel } from "@/components/hud";
import { Button } from "@/components/ui";
import { money } from "@/lib/utils";
import type { Tone } from "@/lib/hud";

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
type Opportunity = {
  price: number;
  shipping: null;
  shippingMessage: string;
  classico: FeeNet;
  premium: FeeNet;
};

const LISTING_TYPE_LABELS: Record<string, string> = { gold_pro: "Premium", gold_special: "Classico", gold: "Ouro" };

// Podio: top-3 ganha destaque de vitrine (Panel showcase + tom de Chip diferenciado).
const PODIUM_TONE: Record<number, Tone> = { 1: "ok", 2: "info", 3: "warn" };

export function RankingProductCard({ item, position }: { item: RankingItem; position: number }) {
  const [copied, setCopied] = useState(false);
  const [showListings, setShowListings] = useState(false);
  const [opp, setOpp] = useState<Opportunity | null>(null);
  const [oppLoading, setOppLoading] = useState(false);
  const [oppError, setOppError] = useState<string | null>(null);
  const listings = (item.listings ?? []).filter((listing) => listing.permalink);
  const isPodium = position <= 3;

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
    <Panel variant={isPodium ? "showcase" : "flat"} className={isPodium ? "hud-rise overflow-hidden" : "overflow-hidden"}>
      <div className="relative aspect-square" style={{ background: "var(--line)" }}>
        <div className="absolute left-2 top-2 z-10">
          <Chip tone={PODIUM_TONE[position] ?? "muted"}>#{position}</Chip>
        </div>
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={image} alt="" className="h-full w-full object-contain" />
        ) : (
          <div className="flex h-full items-center justify-center"><ImageOff style={{ color: "var(--muted)" }} /></div>
        )}
      </div>
      <div className="p-4">
        <h3 className="line-clamp-2 text-sm font-semibold" style={{ color: "var(--ink)" }}>{name}</h3>
        <p className="mt-2 tabular-nums text-sm font-bold" style={{ color: "var(--ink)" }}>
          {median != null ? money(median) : "Sem preco"}
          {min != null && max != null && (
            <span className="ml-1 tabular-nums text-xs font-normal" style={{ color: "var(--muted)" }}>({money(min)}–{money(max)})</span>
          )}
        </p>
        <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
          {item.brand ?? "-"}
          {item.sellers ? ` · ${item.sellers} anuncio(s)` : ""}
        </p>
        {item.kind === "seller" && (
          <p className="mt-1 text-[11px]" style={{ color: "var(--muted)" }}>Produto de vendedor (sem página de catálogo) — o ML não expoe preço/concorrentes/link deste tipo.</p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button onClick={copyReference} variant="primary" className="h-8 px-3 text-xs">
            {copied ? <><Check size={14} /> Copiado</> : <><Copy size={14} /> Copiar referência</>}
          </Button>
          {item.permalink ? (
            <a
              className="focus-ring inline-flex items-center gap-1 rounded-full border px-3 py-2 text-xs font-medium hover:bg-[var(--line)]"
              style={{ borderColor: "var(--line)", color: "var(--ink)" }}
              href={item.permalink}
              target="_blank"
              rel="noreferrer"
            >
              <ExternalLink size={14} /> Ver no ML
            </a>
          ) : (
            <a
              className="focus-ring inline-flex items-center gap-1 rounded-full border px-3 py-2 text-xs font-medium hover:bg-[var(--line)]"
              style={{ borderColor: "var(--line)", color: "var(--ink)" }}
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
          <div className="mt-3 border-t pt-2" style={{ borderColor: "var(--line)" }}>
            {!opp && !oppLoading && (
              <button
                onClick={calcOpportunity}
                className="inline-flex items-center gap-1 text-xs font-medium hover:text-[var(--ink)]"
                style={{ color: "var(--muted)" }}
              >
                <PiggyBank size={14} /> Quanto sobra? (taxas do ML)
              </button>
            )}
            {oppLoading && <p className="text-xs" style={{ color: "var(--muted)" }}>Calculando taxas...</p>}
            {oppError && <p className="text-xs" style={{ color: "var(--danger)" }}>{oppError}</p>}
            {opp && (
              <div className="text-xs">
                <p style={{ color: "var(--muted)" }}>Vendendo a {money(opp.price)}, depois da comissao do ML voce fica com:</p>
                <div className="mt-1 flex gap-3 tabular-nums">
                  <span style={{ color: "var(--muted)" }}>Classico <b style={{ color: "var(--ok)" }}>{money(opp.classico?.net)}</b> <span>({opp.classico?.percentage}%)</span></span>
                  <span style={{ color: "var(--muted)" }}>Premium <b style={{ color: "var(--ok)" }}>{money(opp.premium?.net)}</b> <span>({opp.premium?.percentage}%)</span></span>
                </div>
                <p className="mt-1 text-[11px]" style={{ color: "var(--muted)" }}>
                  Espaco p/ seu CUSTO + envio + lucro. {item.sellers ?? 0} concorrente(s).
                </p>
                <p className="mt-1 text-[11px]" style={{ color: "var(--warn)" }}>
                  {opp.shippingMessage || "Custo e obrigatoriedade de envio indisponiveis; gere a precificacao oficial."}
                </p>
              </div>
            )}
          </div>
        )}

        {listings.length > 0 && (
          <div className="mt-3 border-t pt-2" style={{ borderColor: "var(--line)" }}>
            <button
              onClick={() => setShowListings((value) => !value)}
              className="inline-flex items-center gap-1 text-xs font-medium hover:text-[var(--ink)]"
              style={{ color: "var(--muted)" }}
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
                      className="flex items-center gap-2 rounded-full px-2 py-1 text-xs hover:bg-[var(--line)]"
                    >
                      <span className="tabular-nums font-semibold" style={{ color: "var(--ink)" }}>{money(listing.price ?? null)}</span>
                      {listing.freeShipping && <Truck size={12} style={{ color: "var(--ok)" }} />}
                      {listing.listingType && (
                        <span className="text-[10px]" style={{ color: "var(--muted)" }}>{LISTING_TYPE_LABELS[listing.listingType] ?? listing.listingType}</span>
                      )}
                      <ExternalLink size={12} className="ml-auto" style={{ color: "var(--muted)" }} />
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Panel>
  );
}
