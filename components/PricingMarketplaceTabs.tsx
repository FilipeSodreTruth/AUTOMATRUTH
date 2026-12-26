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

export function MarketplaceLogo({ marketplace }: { marketplace: PricingMarketplace | "amazon" }) {
  if (marketplace === "amazon") {
    return (
      <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 shrink-0">
        <rect width="24" height="24" rx="6" fill="var(--meeting-amazon)" />
        <path
          fill="white"
          fillRule="evenodd"
          d="M7 7c.2-4.1 9.5-5 9.5.6v5c0 .8.5 1.5 1 2l-2.2 1.6-1.4-1.6C10.7 18 6 16 6 12.7c0-3.5 3.6-4.5 7.4-4.5v-.6c0-2.3-3.1-2.3-3.6 0zm6.4 2.9c-2.4 0-4.2.8-4.2 2.6 0 2.5 4.2 2.2 4.2-1.6z"
        />
        <path
          fill="none"
          stroke="var(--meeting-amazon-arrow)"
          strokeWidth="1.5"
          strokeLinecap="round"
          d="M4 17q7 5.5 15 .4M17 17l3-.4-.7 2.6"
        />
      </svg>
    );
  }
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
    // No recorte de 271 px a sacola está centrada em x=110 e o texto começa em x=259.
    // Deslocar só a imagem centraliza a sacola e deixa o texto fora da janela.
    const centerBag = { transform: "translateX(9.4%)" };
    return (
      <span className="inline-block h-5 w-5 shrink-0 overflow-hidden">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/logo-shopee-preta.png"
          alt=""
          style={centerBag}
          className="logo-light h-full w-full object-cover object-left"
        />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/logo-shopee-branca.png"
          alt=""
          style={centerBag}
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
