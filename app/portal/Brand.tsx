import { MarketplaceLogo } from "@/components/PricingMarketplaceTabs";
import { markets } from "@/lib/portal-pricing";

export function TruthLogo() {
  return <span className="inline-flex shrink-0 items-center">
    <img src="/logo-truth-preta.png" alt="Truth Commerce" className="logo-light h-12 w-auto"/>
    <img src="/logo-truth-branca.png" alt="Truth Commerce" className="logo-dark h-12 w-auto"/>
  </span>;
}

export function Platform({ market, type }: { market: string; type?: string }) {
  const listing = type === "gold_special" ? "Clássico" : type === "gold_pro" ? "Premium" : type;
  return <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 align-middle">
    <span className="inline-flex items-center gap-2 whitespace-nowrap font-medium text-[var(--ink)]">
      {(market === "mercado_livre" || market === "shopee" || market === "tiktok") &&
        <span className={market === "shopee" ? "flex w-[17px] overflow-hidden" : "flex"}><MarketplaceLogo marketplace={market}/></span>}
      {markets[market]}
    </span>
    {listing && <span className="rounded-md border border-[var(--line-neutral)] px-1.5 py-0.5 text-xs text-[var(--muted)]">{listing}</span>}
  </span>;
}
