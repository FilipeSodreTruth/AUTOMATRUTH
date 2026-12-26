import { useState } from "react";
import { PriceResponse, type SaveReviews } from "./PriceResponse";
import { Platform } from "./Brand";
import { labels, markets, metrics, expenseTotal, type Price } from "@/lib/portal-pricing";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
function value(key: string, amount?: number) {
  if (amount === undefined) return "—";
  return key === "margin" || key === "target"
    ? amount.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%" : currency.format(amount);
}
function metricName(key: keyof typeof labels, row: Price) {
  if (key === "receivable") return row.market === "mercado_livre" ? "Repasse antes de impostos e extras" : "Recebimento após impostos e extras";
  if (row.market === "mercado_livre" && key === "fees") return "Tarifa total de venda";
  if (row.market === "mercado_livre" && key === "fixed") return "Parcela fixa já incluída na tarifa";
  return labels[key];
}

export function Summary({ row, detail = false }: { row?: Price; detail?: boolean }) {
  if (!row) return <p className="mt-3 text-sm text-[var(--muted)]">Sem preço disponível</p>;
  return <div className={detail ? "pt-3 tabular-nums" : "mt-3 border-t border-[var(--line)] pt-3 tabular-nums"}>
    <p className="mb-2 text-sm"><Platform market={row.market} type={row.type}/></p>
    <div className="my-1 flex flex-wrap items-center gap-2">
      <strong className="text-xl">{currency.format(row.price)}</strong>
      <span className={row.approved ? "text-xs text-[var(--accent)]" : "text-xs text-[var(--warn)]"}>
        {status(row)}
      </span>
    </div>
    <p className="flex flex-wrap gap-x-3 text-xs">
      {row.margin !== undefined && <span>Margem {value("margin", row.margin)}</span>}
      {row.profit !== undefined && <span>Lucro {value("profit", row.profit)}</span>}
    </p>
  </div>;
}

function Simulations({ rows }: { rows: Price[] }) {
  return <div className="mt-4 grid gap-3">
    {!rows.length && <Summary/>}
    {rows.map((row,i) => {
      const details = metrics.filter(key => key !== "margin" && key !== "profit" && row[key] !== undefined);
      return <div key={i} className="rounded-xl border border-[var(--line)] bg-[var(--panel-inset)] px-4 pb-4">
        <Summary row={row} detail/>
        {!!details.length && <details className="mt-3 text-sm">
          <summary className="cursor-pointer text-[var(--muted)]">Composição do preço</summary>
          <dl>{details.map(key => <div key={key} className="mt-2 flex justify-between gap-3">
            <dt>{metricName(key,row)}</dt><dd className="whitespace-nowrap">{value(key, row[key])}</dd>
          </div>)}</dl>
        </details>}
      </div>;
    })}
  </div>;
}

function status(row: Price) {
  if (!row.approved) return "Simulado";
  if (!row.review) return "Proposto";
  if (row.review.decision === "changes") return "Ajuste solicitado";
  return row.review.decision === "approved" ? "Aprovado pelo cliente" : "Aguardando resposta";
}

function Status({ row, compact }: { row: Price; compact?: boolean }) {
  const color = row.review?.decision === "changes" ? "var(--warn)" : row.review?.decision ? "var(--ok)" : "var(--muted)";
  return <span className="block text-xs font-normal" style={{ color }}>{compact && row.review ? <>
    <span className="sm:hidden">{row.review.decision === "changes" ? "Ajuste" : row.review.decision ? "Aprovado" : "Pendente"}</span>
    <span className="hidden sm:inline">{status(row)}</span>
  </> : status(row)}</span>;
}

export function PriceDetails({ rows, productId, save, onReviewDrafts }: {
  rows: Price[]; productId: string; save?: SaveReviews; onReviewDrafts?: () => void
}) {
  const proposals = rows.filter(r => r.approved);
  const simulations = rows.filter(r => !r.approved);
  const [expanded, toggle] = useState(false);
  if (!proposals.length) return <Simulations rows={simulations}/>;
  const extra = metrics.filter(k => !["margin","profit","cost"].includes(k) && proposals.some(r => r[k] !== undefined));
  const ml = proposals.some(r => r.market === "mercado_livre");
  function line(title: string, get: (r: Price) => number | undefined, key = "", bold = false) {
    if (!proposals.some(r => get(r) !== undefined)) return null;
    return <tr key={title} className={bold ? "bg-[var(--panel-inset)] font-semibold" : "border-t border-[var(--line)]"}>
      <th scope="row" className="text-left font-normal">{title}</th>
      {proposals.map(r => <td key={r.market} className="whitespace-nowrap">{value(key, get(r))}</td>)}
    </tr>;
  }
  return <div className="mt-4 grid min-w-0 gap-4">
    <div className="overflow-x-auto rounded-xl border border-[var(--line)]">
      <table className="w-full text-right text-xs tabular-nums sm:text-sm [&_td]:px-1 [&_td]:py-2 [&_th]:px-1 [&_th]:py-2 sm:[&_td]:px-3 sm:[&_th]:px-3">
        <thead><tr><th className="text-left">Por unidade</th>
          {proposals.map(r => <th scope="col" key={r.market}>
            <span className="hidden sm:block"><Platform market={r.market} type={r.type}/></span>
            <span className="sm:hidden">{r.market === "mercado_livre" ? "Mercado Livre" : markets[r.market]}
              {r.type && <small className="block">{r.type === "gold_pro" ? "Premium" : "Clássico"}</small>}</span>
          </th>)}
        </tr></thead>
        <tbody>
          {line("Preço de venda", r => r.price, "", true)}
          {line(labels.cost, r => r.cost)}
          {line("Despesas totais", expenseTotal)}
          {expanded && extra.map(k => line(k === "fees" ? "Tarifa de venda" : labels[k], r => r[k], k))}
          {line(labels.profit, r => r.profit, "profit", true)}
          {line(labels.margin, r => r.margin, "margin", true)}
          {proposals.some(r => r.review) && <tr aria-live="polite"><th className="text-left font-normal">Resposta</th>
            {proposals.map(r => <td key={r.market}><Status row={r} compact/></td>)}</tr>}
        </tbody>
      </table>
    </div>
    {!!extra.length && <button className="justify-self-start text-sm font-medium text-[var(--accent)]" aria-expanded={expanded}
      onClick={() => toggle(!expanded)}>{expanded ? "Ocultar composição" : "Ver composição"}</button>}
    {expanded && <div className="space-y-1 text-xs text-[var(--muted)]">
      {ml && extra.includes("fixed") && extra.includes("fees") && <p>No Mercado Livre, a tarifa de venda já inclui a parcela fixa.</p>}
      {extra.includes("receivable") && <p>O valor a receber considera impostos e outras despesas na Shopee e no TikTok Shop. No Mercado Livre, é o repasse antes desses descontos.</p>}
      {extra.includes("shipping") && proposals.some(r => r.market === "tiktok") && <p>No TikTok Shop, o frete corresponde à taxa de serviço de envio.</p>}
    </div>}
    <PriceResponse rows={proposals} productId={productId} save={save} onReviewDrafts={onReviewDrafts}/>
    {!!simulations.length && <details><summary className="cursor-pointer text-sm">Simulações para consulta ({simulations.length})</summary>
      <Simulations rows={simulations}/></details>}
  </div>;
}

export function PriceTable({ items, go, market }: {
  items: { title: string; sku: string | null; prices: Price[]; photos: string[] }[]; go: (index: number) => void; market: string
}) {
  const columns = Object.keys(markets).filter(m => (!market || m === market) && items.some(p => p.prices.some(r => r.market === m)));
  if (!columns.length) return <p className="py-4">Nenhum preço disponível para esta seleção.</p>;
  return <div className="overflow-hidden rounded-xl border border-[var(--line)] text-sm tabular-nums">
    <div className="hidden items-center gap-4 bg-[var(--panel-inset)] px-4 py-3 md:flex">
      <strong className="min-w-0 flex-[2]">Produto</strong>
      {columns.map(m => <div key={m} className="flex-1"><Platform market={m}/></div>)}
    </div>
    {items.map((item,i) => <button key={i} onClick={() => go(i)}
      className="flex w-full flex-col gap-3 border-t border-[var(--line)] p-4 text-left hover:bg-[var(--panel)] md:flex-row md:items-center md:gap-4">
      <span className="flex min-w-0 items-center gap-3 md:flex-[2]">
        {item.photos[0] && <img alt="" src={item.photos[0]} referrerPolicy="no-referrer" loading="lazy"
          className="h-12 w-12 shrink-0 rounded-lg bg-[var(--panel-inset)] object-contain"/>}
        <span className="min-w-0"><strong className="block truncate font-medium">{item.title}</strong>
          <small className="text-[var(--muted)]">{item.sku ? "SKU " + item.sku : "Sem SKU"}</small></span>
      </span>
      {columns.map(m => {
        const prices = item.prices.filter(r => r.market === m);
        return <span key={m} className="flex flex-1 justify-between gap-1 md:block">
          <span className="md:hidden"><Platform market={m}/></span>
          <span className="text-right md:text-left">{prices.length ? prices.map((r,j) => <span key={j} className="block">
            <strong>{currency.format(r.price)}</strong>
            {r.margin !== undefined && <small className="ml-2 text-[var(--muted)]">Margem {value("margin",r.margin)}</small>}
            {prices.length > 1 && r.type && <small> {r.type === "gold_pro" ? "Premium" : "Clássico"}</small>}
            <Status row={r}/>
          </span>) : "—"}</span>
        </span>;
      })}
    </button>)}
  </div>;
}
