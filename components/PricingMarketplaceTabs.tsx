import Link from "next/link";

export type PricingMarketplace = "mercado_livre" | "shopee" | "tiktok";

const tabs: Array<{ marketplace: PricingMarketplace; label: string }> = [
  { marketplace: "mercado_livre", label: "Mercado Livre" },
  { marketplace: "shopee", label: "Shopee" },
  { marketplace: "tiktok", label: "TikTok Shop" }
];

export function PricingMarketplaceTabs({
  active
}: {
  active: PricingMarketplace;
}) {
  return (
    <nav
      aria-label="Marketplace da precificação"
      className="mb-6 flex gap-2 border-b"
      style={{ borderColor: "var(--line)" }}
    >
      {tabs.map((tab) => {
        const isActive = tab.marketplace === active;
        return (
          <Link
            key={tab.marketplace}
            href={`/precificacao?marketplace=${tab.marketplace}`}
            aria-current={isActive ? "page" : undefined}
            className="focus-ring -mb-px flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-colors"
            style={{
              borderColor: isActive ? "var(--ink)" : "transparent",
              color: isActive ? "var(--ink)" : "var(--muted)"
            }}
          >
            <MarketplaceLogo marketplace={tab.marketplace} />
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

export function MarketplaceLogo({ marketplace }: { marketplace: PricingMarketplace }) {
  if (marketplace === "mercado_livre") {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src="/logo-mercado-livre.jpeg"
        alt=""
        className="h-5 w-5 shrink-0 rounded-full object-cover"
      />
    );
  }
  if (marketplace === "shopee") {
    return (
      <span className="h-5 w-5 shrink-0 overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/logo-shopee-preta.png"
          alt=""
          className="logo-light h-full w-full object-cover object-left"
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/logo-shopee-branca.png"
          alt=""
          className="logo-dark h-full w-full object-cover object-left"
        />
      </span>
    );
  }
  return (
    <span className="h-5 w-5 shrink-0 overflow-hidden">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo-tiktok-preta.svg"
        alt=""
        className="logo-light h-full w-full object-cover object-left"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/logo-tiktok-branca.svg"
        alt=""
        className="logo-dark h-full w-full object-cover object-left"
      />
    </span>
  );
}
