"use client";
import { MarketplaceLogo } from "./PricingMarketplaceTabs";
import { markets, localFees, maxLocalCents, type Market, type LocalMarket } from "@/lib/meeting-market";
import { priceInReais } from "@/lib/sales-meeting";
import { Select, Input } from "./ui";
import type { Product, Analysis } from "@/lib/meeting-project";
import {
  maxAmazonCents,
  amazonAccountLabel,
  amazonCategories,
  amazonFees,
  amazonKeys,
  suggestAmazon,
  type AmazonCategory,
  type AmazonSettings
} from "@/lib/amazon-dba";
import { money } from "@/lib/utils";

const sortedKeys = [...amazonKeys].sort((a, b) =>
  amazonCategories[a].label.localeCompare(amazonCategories[b].label, "pt-BR")
);

export function MeetingChannels({
  market,
  change,
  comparing
}: {
  market: Market;
  comparing?: boolean;
  change: (m: Market) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Marketplace da simulação"
      className="grid grid-cols-2 gap-1 rounded-control sm:flex border border-line bg-panel p-1 sm:w-fit"
    >
      {(Object.keys(markets) as Market[]).map((m) => (
        <button
          key={m}
          aria-pressed={!comparing && m === market}
          className="focus-ring flex min-h-11 flex-1 flex-col items-center justify-center gap-1 whitespace-nowrap rounded-lg px-1 py-1 text-xs sm:flex-row sm:gap-2 sm:text-sm font-medium text-muted hover:text-ink aria-pressed:bg-panel-inset aria-pressed:text-ink sm:px-3"
          onClick={() => change(m)}
        >
          <MarketplaceLogo marketplace={m} />
          {markets[m]}
        </button>
      ))}
    </div>
  );
}

export function ChannelCosts({ market, price }: { market: Exclude<LocalMarket, "amazon">; price: string }) {
  const cents = Math.round((priceInReais(price) ?? 0) * 100);
  const fees = cents && cents <= maxLocalCents ? localFees(market, cents) : null;
  const shopee = market === "shopee";
  return (
    <div className="space-y-3 border-t border-line pt-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>Tarifas de {markets[market]}</strong>
        <span className="text-xs text-muted">Estimativa · {shopee ? "CNPJ" : "por item"}</span>
      </div>
      {fees ? (
        <dl className="space-y-2 rounded-control bg-panel-inset p-4 tabular-nums">
          <div className="flex justify-between gap-2">
            <dt>Comissão · {fees.percentBps / 100}%</dt>
            <dd>{money(fees.percentFeeCents / 100)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt>Tarifa por item</dt>
            <dd>{money(fees.fixedFeeCents / 100)}</dd>
          </div>
          {!shopee && (
            <div className="flex justify-between gap-2">
              <dt>Serviço de envio · incluído nas tarifas</dt>
              <dd>{money(fees.shippingCents / 100)}</dd>
            </div>
          )}
        </dl>
      ) : (
        <p className="text-muted">
          {cents > maxLocalCents ? "Preço fora da tabela." : "Informe o preço para calcular as tarifas."}
        </p>
      )}
      <p className="text-xs leading-relaxed text-muted">
        Estimativa do AutomaTruth. Confira as condições da conta.
      </p>
    </div>
  );
}

export function AmazonCosts({
  analysis,
  product,
  update,
  configure
}: {
  analysis: Analysis;
  product: Product;
  update: (patch: Partial<Product>) => void;
  configure: (settings: AmazonSettings) => void;
}) {
  const a = analysis.pricing.local!.amazon!;
  const cents = Math.round((priceInReais(analysis.scenario.price) ?? 0) * 100);
  const fees = cents <= maxLocalCents ? amazonFees(cents, a) : null;
  const category = a.category && amazonCategories[a.category];
  const suggestion = suggestAmazon(product.scenario.name);
  const label =
    category && category.split && cents > category.split
      ? category.rate + "% + 10% no excedente"
      : category && category.rate + "%";
  const { plan, origin, benefits } = a;
  const parcel = analysis.listing;
  const dimensions = [
    ["weightG", "Peso (g)"],
    ["heightCm", "Altura (cm)"],
    ["widthCm", "Largura (cm)"],
    ["lengthCm", "Comp. (cm)"]
  ] as const;
  const settings = { plan, origin, benefits };
  return (
    <div className="space-y-3 border-t border-line pt-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <strong>Amazon · DBA</strong>
        <a
          className="text-xs text-muted underline"
          href="https://venda.amazon.com.br/precos"
          target="_blank"
          rel="noreferrer"
        >
          Tabela de tarifas
        </a>
      </div>
      <label className="block">
        {product.amazonCategory ? "Categoria da Amazon" : "Categoria sugerida"}
        <Select
          className="mt-1"
          value={product.amazonCategory ?? ""}
          onChange={(e) =>
            update({ amazonCategory: (e.target.value || undefined) as AmazonCategory | undefined })
          }
        >
          <option value="">
            {suggestion ? amazonCategories[suggestion].label + " · automática" : "Selecione a categoria"}
          </option>
          {sortedKeys.map((key) => (
            <option key={key} value={key}>
              {amazonCategories[key].label}
            </option>
          ))}
        </Select>
      </label>
      {a.error ? (
        <p className="text-warn">{a.error}</p>
      ) : fees && category ? (
        <dl className="space-y-2 rounded-control bg-panel-inset p-4 tabular-nums">
          <div className="flex justify-between gap-2">
            <dt>
              Comissão · {label}
              {fees.percentFeeCents === category.min ? " · mínimo" : ""}
            </dt>
            <dd>{money(fees.percentFeeCents / 100)}</dd>
          </div>
          <div className="flex justify-between">
            <dt>Logística DBA</dt>
            <dd>{money(fees.shippingCents / 100)}</dd>
          </div>
          {fees.fixedFeeCents > 0 && (
            <div className="flex justify-between">
              <dt>Plano Individual</dt>
              <dd>{money(fees.fixedFeeCents / 100)}</dd>
            </div>
          )}
          {fees.benefitCents > 0 && (
            <div className="flex justify-between">
              <dt>Amazon Vantagens</dt>
              <dd>{money(fees.benefitCents / 100)}</dd>
            </div>
          )}
          <div className="flex justify-between border-t border-line pt-2 font-semibold">
            <dt>Tarifas estimadas</dt>
            <dd>{money((fees.totalFeeCents + fees.shippingCents) / 100)}</dd>
          </div>
        </dl>
      ) : (
        <p className="text-muted">
          {cents > maxAmazonCents
            ? "Pedido acima do limite DBA de R$ 20 mil."
            : "Informe o preço para calcular as tarifas."}
        </p>
      )}
      <details className="rounded-control bg-panel-inset p-3 text-xs">
        <summary className="cursor-pointer">Conta · {amazonAccountLabel(a)} · Editar</summary>
        <div className="mt-3 space-y-3">
          <p className="text-muted">
            Vale para todos os produtos desta reunião. A mensalidade fica fora da margem por unidade.
          </p>
          <label className="block">
            Plano
            <Select
              className="mt-1"
              value={plan}
              onChange={(e) => configure({ ...settings, plan: e.target.value as AmazonSettings["plan"] })}
            >
              <option value="professional">Profissional</option>
              <option value="individual">Individual · R$ 2 por item</option>
            </Select>
          </label>
          <label className="block">
            Amazon Vantagens
            <Select
              className="mt-1"
              value={benefits}
              onChange={(e) =>
                configure({ ...settings, benefits: e.target.value as AmazonSettings["benefits"] })
              }
            >
              <option value="none">Sem programa</option>
              <option value="pix">Pix · 1,5%</option>
              <option value="installments">Parcelamento · 1,5%</option>
              <option value="both">Pix e parcelamento · 2,5%</option>
            </Select>
          </label>
          <label className="block">
            Origem de expedição · a partir de R$ 200
            <Select
              className="mt-1"
              value={origin}
              onChange={(e) => configure({ ...settings, origin: e.target.value as AmazonSettings["origin"] })}
            >
              <option value="unknown">Não informada · maior tarifa</option>
              <option value="sp">São Paulo capital</option>
              <option value="capital">Outras capitais do Sul e Sudeste</option>
              <option value="other">Demais origens</option>
            </Select>
          </label>
        </div>
      </details>
      <details className="text-xs text-muted">
        <summary className="cursor-pointer">{analysis.packageNote} · Ajustar</summary>
        <p className="my-2">
          As medidas valem também para o Mercado Livre. O DBA considera o maior peso entre real e cúbico mais
          20 g.
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {dimensions.map(([key, label]) => (
            <label key={key}>
              {label}
              <Input
                inputMode="numeric"
                className="mt-1"
                maxLength={6}
                value={parcel[key]}
                onChange={(e) =>
                  update({
                    listing: { ...parcel, packageMode: "manual", [key]: e.target.value.replace(/\D/g, "") }
                  })
                }
              />
            </label>
          ))}
        </div>
        {parcel.packageMode === "manual" && (
          <button
            className="mt-3 underline"
            onClick={() => update({ listing: { ...parcel, packageMode: "auto" } })}
          >
            Usar estimativa
          </button>
        )}
      </details>
      {cents >= 7900 && !a.error && (
        <p className="text-xs text-muted">
          Peso faturável estimado de {a.grams} g.
          {cents >= 20000 && origin === "unknown"
            ? " Sem origem informada, usamos a maior tarifa regional."
            : ""}
        </p>
      )}
      {cents === 3000 && (
        <p className="text-xs text-warn">
          Limite de faixa. Usamos R$ 6,50 conforme a página de preços. Confirme na conta.
        </p>
      )}
    </div>
  );
}
