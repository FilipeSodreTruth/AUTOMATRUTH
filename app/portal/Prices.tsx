import { labels, markets, metrics, type Price } from "@/lib/portal-pricing";

const currency = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
function value(key: string, amount?: number) {
  if (amount === undefined) return "—";
  return key === "margin" || key === "target"
    ? amount.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + "%" : currency.format(amount);
}
function platform(row: Price) {
  const type = row.type === "gold_special" ? "Clássico" : row.type === "gold_pro" ? "Premium" : row.type;
  return [markets[row.market], type].filter(Boolean).join(" · ");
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
    <p className="text-xs text-[var(--muted)]">{platform(row)}</p>
    <div className="my-1 flex flex-wrap items-center gap-2">
      <strong className="text-xl">{currency.format(row.price)}</strong>
      <span className={row.approved ? "text-xs text-[var(--accent)]" : "text-xs text-[var(--warn)]"}>
        {row.approved ? "Aprovado" : "Simulado"}
      </span>
    </div>
    <p className="flex flex-wrap gap-x-3 text-xs">
      {row.margin !== undefined && <span>Margem {value("margin", row.margin)}</span>}
      {row.profit !== undefined && <span>Lucro {value("profit", row.profit)}</span>}
    </p>
  </div>;
}

export function PriceDetails({ rows }: { rows: Price[] }) {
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

export function PriceTable({ items, go, market }: {
  items: { title: string; sku: string | null; prices: Price[] }[]; go: (index: number) => void; market: string
}) {
  const rows = items.flatMap((item,i) => item.prices.filter(p => !market || p.market === market).map(row => ({item,i,row})));
  const columns = metrics.filter(k => ["margin","profit"].includes(k) && rows.some(r => r.row[k] !== undefined));
  return <div className="overflow-auto rounded-xl border border-[var(--line)]">
    <table className="w-full whitespace-nowrap text-left text-sm tabular-nums [&_td]:p-4 [&_th]:p-4">
      <thead className="bg-[var(--panel-inset)]"><tr>
        <th>Produto</th><th>Plataforma</th><th>Situação</th><th>Preço de venda</th>
        {columns.map(k => <th key={k}>{labels[k]}</th>)}
      </tr></thead>
      <tbody>{rows.map(({item,i,row},idx) => <tr key={idx} className="border-t border-[var(--line)] hover:bg-[var(--panel)]">
        <td><button onClick={() => go(i)} className="block max-w-64 truncate text-left hover:underline">{item.title}</button>
          <small className="text-[var(--muted)]">{item.sku}</small></td>
        <td>{platform(row)}</td><td>{row.approved ? "Aprovado" : "Simulado"}</td>
        <td className="font-semibold">{currency.format(row.price)}</td>
        {columns.map(k => <td key={k}>{value(k,row[k])}</td>)}
      </tr>)}</tbody>
    </table>
    {!rows.length && <p className="p-4">Nenhum preço disponível para esta seleção.</p>}
  </div>;
}
