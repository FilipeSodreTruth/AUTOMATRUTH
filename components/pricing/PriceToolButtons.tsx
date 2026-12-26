import { Calculator, Percent } from "lucide-react";

export type PriceTool = "composition" | "promo" | null;

export function PriceToolButtons({ name, expanded, setExpanded }: {
  name: string;
  expanded: PriceTool;
  setExpanded: (value: PriceTool) => void;
}) {
  return ([
    ["composition", "Composição", Calculator], ["promo", "Promoções", Percent]
  ] as const).map(([key, title, Icon]) => (
    <button key={key} type="button" aria-expanded={expanded === key} aria-label={`${title} de ${name}`}
      onClick={() => setExpanded(expanded === key ? null : key)}
      className="focus-ring inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors hover:bg-[var(--panel-inset)]"
      style={{
        borderColor: expanded === key ? "var(--accent)" : "var(--line)",
        color: key === "promo" || expanded === key ? "var(--accent)" : "var(--ink)",
        background: expanded === key ? "color-mix(in srgb, var(--accent) 8%, transparent)" : undefined
      }}>
      <Icon size={14} />{title}
    </button>
  ));
}
