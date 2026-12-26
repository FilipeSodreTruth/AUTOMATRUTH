import { commissionAmount, type PricingDecisionResult } from "@/components/PricingDecisionTable";
import { toPricingDecision } from "@/lib/pricing-decision-view";
import { money } from "@/lib/utils";

export function MlPriceComposition({ result }: { result: PricingDecisionResult }) {
  const decision = toPricingDecision(result);
  const fixed = result.fixedFeeAmount ?? 0;
  const commission = commissionAmount(result.marketplaceFeeAmount, fixed);
  const complete = commission != null && result.shippingCostAmount != null;
  const lines = [
    ["Preço recomendado", result.suggestedPrice],
    ["Comissão", commission],
    ["Tarifa fixa", fixed],
    ["Frete do vendedor", result.shippingCostAmount],
    ["Você recebe", complete ? decision.netReceivable : null],
    ["Custo do produto", result.cost],
    ["Impostos", decision.taxAmount],
    ["Encargos extras", decision.extraFeeAmount],
    ["Lucro", complete ? decision.profit : null]
  ] as const;

  return (
    <div className="mt-3 rounded-md border border-[var(--line)] bg-[var(--panel-inset)] p-4">
      <div className="mb-3 text-sm font-semibold">Composição do preço recomendado</div>
      <dl aria-label="Composição do preço recomendado" className="grid gap-x-6 text-sm sm:grid-flow-col sm:grid-rows-5">
        {lines.map(([name, value], i) => (
          <div key={name} className={"flex justify-between gap-3 py-1 " +
            (i === 4 || i === 8 ? "mt-1 border-t border-[var(--line-neutral)] pt-2 font-semibold" : "")}>
            <dt>{name}</dt>
            <dd className="tabular-nums" style={{ color: i === 8 && value != null
              ? value < 0 ? "var(--danger)" : "var(--ok)" : "var(--ink)" }}>
              {value == null ? "—" : money(value)}
            </dd>
          </div>
        ))}
      </dl>
      {!complete && <p className="mt-2 text-xs text-[var(--warn)]">Cotação incompleta. Confira a comissão e o frete.</p>}
    </div>
  );
}
