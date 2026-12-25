import Link from "next/link";

export type UsageTab = "custo" | "clientes" | "layout" | "assistentes" | "erros";

const TABS: Array<{ tab: UsageTab; label: string }> = [
  { tab: "custo", label: "Custo de IA" },
  { tab: "assistentes", label: "Assistentes" },
  { tab: "clientes", label: "Clientes" },
  // Layout Nuvemshop e um agente SEPARADO (repo robo-de-fotos-truthcommerce),
  // que so compartilha com a gente a assinatura do Codex. Aba propria porque
  // misturar com "Custo de IA" daria a impressao de ser gasto do robo de imagens.
  { tab: "layout", label: "Layout Nuvemshop" },
  // Falhas enviadas pelo robô de fotos do PC do operador (2026-12-02).
  { tab: "erros", label: "Erros do robô" },
];

// Aba "Clientes" (relatorio comercial por conta cliente) separada da aba de
// custo/Codex - antes vinha espremida entre PaidImagesSection e CodexUsageSection
// na mesma pagina, dando a impressao de que era parte do bloco do Codex. Mesmo
// padrao de aba de PricingMarketplaceTabs (query param na propria rota).
export function UsageTabs({ active }: { active: UsageTab }) {
  return (
    <nav aria-label="Secao de uso e gasto" className="mb-6 flex flex-wrap gap-2 border-b" style={{ borderColor: "var(--line)" }}>
      {TABS.map((t) => {
        const isActive = t.tab === active;
        return (
          <Link
            key={t.tab}
            href={t.tab === "custo" ? "/usage" : `/usage?tab=${t.tab}`}
            aria-current={isActive ? "page" : undefined}
            className="focus-ring -mb-px flex items-center gap-2 border-b-2 px-4 py-3 text-sm font-semibold transition-colors"
            style={{
              borderColor: isActive ? "var(--ink)" : "transparent",
              color: isActive ? "var(--ink)" : "var(--muted)",
            }}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
