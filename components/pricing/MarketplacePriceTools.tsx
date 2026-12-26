"use client";

import { useState, type ReactNode } from "react";
import type { Presentation as ShopeePresentation, ShopeePricingTableResult } from "@/components/ShopeePricingTable";
import { affiliateFeeCentsFor, percentToBps, type Presentation as TikTokPresentation } from "@/components/TikTokPricingTable";
import { fromJsonString } from "@/lib/json";
import { calculatePromotion, type PromotionInput } from "@/lib/marketplace-promotion";
import type { ShopeeSellerType } from "@/lib/shopee-pricing";
import { money } from "@/lib/utils";
import { PriceToolButtons, type PriceTool } from "./PriceToolButtons";
import { PromotionCalculator } from "./PromotionCalculator";

type Props = {
  children: ReactNode;
  result: ShopeePricingTableResult;
  presentation: ShopeePresentation | TikTokPresentation | null;
} & (
  | { market: "shopee"; sellerType: ShopeeSellerType; mismatch: boolean; ready: boolean }
  | { market: "tiktok"; affiliateBps: number }
);

const cents = (value: number | null) => Math.round((value ?? 0) * 100);
const percentAmount = (price: number, bps: number) => Math.round(price * bps / 10000);

export function MarketplacePriceTools(props: Props) {
  const [expanded, setExpanded] = useState<PriceTool>(null);
  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        {props.children}
        <PriceToolButtons name={props.result.productName} expanded={expanded} setExpanded={setExpanded} />
      </div>
      {expanded && <ToolPanel {...props} tool={expanded} />}
    </>
  );
}

function ToolPanel(props: Props & { tool: NonNullable<PriceTool> }) {
  const { presentation, result } = props;
  if (!presentation) return <Notice>Informe um preço válido para este produto.</Notice>;
  const { costCents, priceCents, scenario } = presentation;
  const taxBps = percentToBps(result.taxPercent);
  const extraPercentBps = percentToBps(result.extraPercent);
  const extraFixedCents = cents(result.extraFixedFee);
  const shipping = scenario
    ? "sellerShippingCostCents" in scenario ? scenario.sellerShippingCostCents : scenario.shippingServiceFeeCents
    : cents(result.shippingCostAmount);
  const validCost = costCents != null && costCents > 0;
  if (props.tool === "promo") {
    if (!validCost) return <Notice>Informe o custo do produto para simular a margem.</Notice>;
    if (props.market === "shopee") {
      if (!props.ready) return <Notice>A configuração da Shopee precisa estar disponível para simular.</Notice>;
      if (props.mismatch) return <Notice>O tipo de vendedor mudou. Gere uma nova precificação antes de simular.</Notice>;
    }
    const input: PromotionInput = {
      priceCents, costCents, taxBps, extraPercentBps, extraFixedCents,
      ...(props.market === "shopee"
        ? { market: props.market, sellerType: props.sellerType, sellerShippingCostCents: shipping }
        : { market: props.market, affiliateBps: props.affiliateBps })
    };
    return <PromotionCalculator price={priceCents / 100} recommended={result.suggestedPrice}
      desiredMarginPercent={result.desiredMarginPercent} context={JSON.stringify([result.id, input])}
      calculate={target => calculatePromotion(input, target)} />;
  }

  // O cartão pode refletir uma rodada antiga. Abra os valores salvos, sem recalcular
  // a comissão com a política atual até o operador editar o preço ou simular.
  const tax = percentAmount(priceCents, taxBps);
  const extras = percentAmount(priceCents, extraPercentBps) + extraFixedCents;
  const total = presentation.totalFeeCents - tax - extras - shipping;
  const fees = scenario?.fees ?? fromJsonString<Record<string, number>>(result.rawMarketplaceFee, {});
  const commission = fees?.percentFeeCents ?? cents(result.marketplaceFeeAmount);
  const fixed = fees?.fixedFeeCents ?? cents(result.fixedFeeAmount);
  const cpf = fees && typeof fees === "object" && "cpfExtraCents" in fees ? fees.cpfExtraCents : 0;
  const detailed = [commission, fixed, cpf].every(n => Number.isSafeInteger(n) && n >= 0)
    && commission + fixed + cpf === total;
  const lines: [string, number | null][] = [["Preço de venda", priceCents]];
  if (detailed) {
    lines.push(["Comissão", commission], ["Tarifa fixa", fixed]);
    if (cpf) lines.push(["Adicional CPF", cpf]);
  } else {
    lines.push(["Tarifas da plataforma", total]);
  }
  lines.push(
    [props.market === "shopee" ? "Frete do vendedor" : "Taxa de serviço de envio", shipping],
    ["Impostos", tax], ["Encargos extras", extras], ["Você recebe", presentation.netReceivableCents],
    ["Custo do produto", validCost ? costCents : null], ["Lucro", validCost ? presentation.profitCents : null]
  );
  if (props.market === "tiktok" && props.affiliateBps > 0) {
    const fee = affiliateFeeCentsFor(priceCents, props.affiliateBps);
    lines.push(["Comissão de afiliado", fee], ["Lucro com afiliado",
      validCost && presentation.profitCents != null ? presentation.profitCents - fee : null]);
  }
  return (
    <div className="mt-3 rounded-md border border-[var(--line)] bg-[var(--panel-inset)] p-4">
      <h4 className="mb-3 text-sm font-semibold">Composição do preço</h4>
      <dl aria-label="Composição do preço" className={"grid gap-x-6 text-sm sm:grid-flow-col " +
        (lines.length > 10 ? "sm:grid-rows-6" : "sm:grid-rows-5")}>
        {lines.map(([name, value]) => (
          <div key={name} className={"flex justify-between gap-3 py-1 " +
            (name === "Você recebe" || name.startsWith("Lucro") ? "border-t border-[var(--line-neutral)] font-semibold" : "")}>
            <dt>{name}</dt>
            <dd className="tabular-nums" style={{ color: name.startsWith("Lucro") && value != null
              ? value < 0 ? "var(--danger)" : "var(--ok)" : "var(--ink)" }}>
              {value == null ? "—" : money(value / 100)}
            </dd>
          </div>
        ))}
      </dl>
      {!validCost && <Notice>Informe o custo do produto para conferir o lucro.</Notice>}
      {props.market === "shopee" && props.mismatch && <Notice>O tipo de vendedor mudou. Confira a configuração e gere uma nova rodada.</Notice>}
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return <p role="status" className="mt-3 text-xs text-[var(--warn)]">{children}</p>;
}
