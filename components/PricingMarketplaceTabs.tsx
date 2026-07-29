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
            className="focus-ring -mb-px border-b-2 px-4 py-3 text-sm font-semibold transition-colors"
            style={{
              borderColor: isActive ? "var(--ink)" : "transparent",
              color: isActive ? "var(--ink)" : "var(--muted)"
            }}
          >
            {tab.label}
          </Link>
        );
      })}
    </nav>
  );
}
