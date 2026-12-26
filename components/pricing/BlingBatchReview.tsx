"use client";

import { BlingRecovery } from "./BlingRecovery";
import { useState } from "react";
import { ChevronDown, ChevronRight, Search } from "lucide-react";
import { Input } from "@/components/ui";
import { MarketplaceLogo, type PricingMarketplace as Market } from "@/components/PricingMarketplaceTabs";
import { markets } from "@/lib/portal-pricing";
import { money } from "@/lib/utils";
import type { Change } from "@/lib/bling-multi";

export type BatchRow = {
  productId: string;
  sku?: string | null;
  name: string;
  market: Market;
  planId?: string;
  changes?: Change[];
  skus?: string[];
  store?: number;
  error?: string;
  priceChange?: boolean;
  recoveryId?: string;
  review?: { store: number; skus: string[]; changes: Change[]; prices: number[] };
  sent?: boolean;
  skip?: boolean;
};

export function isReady(row: BatchRow) {
  return Boolean(row.planId && !row.sent && !row.error);
}

const perPage = 8;
const filters = { all: "Todos", review: "Com pendência", ready: "Prontos", done: "Concluídos" };
export type BatchFilter = keyof typeof filters;

function groupByProduct(rows: BatchRow[]) {
  const groups = new Map<string, BatchRow[]>();
  for (const row of rows) {
    const group = groups.get(row.productId);
    if (group) group.push(row);
    else groups.set(row.productId, [row]);
  }
  return Array.from(groups.values()).map(destinations => {
    const { productId, sku, name } = destinations[0];
    const skus = destinations.find(d => d.skus?.length)?.skus ?? [];
    const status = destinations.some(d => d.error) ? "review" : destinations.some(isReady) ? "ready" : "done";
    return { productId, name, sku: sku || skus[0], variants: Math.max(0, skus.length - 1), status, destinations };
  });
}

export function BlingBatchReview({ rows, enabled, busy, toggle, filter, query, onFilter, onCheck }: {
  rows: BatchRow[];
  enabled: boolean;
  busy: boolean;
  toggle: (row: BatchRow) => void;
  filter: BatchFilter;
  query: string;
  onCheck?: (row: BatchRow, close: boolean) => void;
  onFilter: (filter: BatchFilter, query: string) => void;
}) {
  const [expanded, expand] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const groups = groupByProduct(rows);
  const needle = query.trim().toLowerCase();
  const visible = groups.filter(group => {
    if (filter !== "all" && filter !== group.status) return false;
    if (!needle) return true;
    return [group.name, group.sku, ...group.destinations.flatMap(d => d.skus ?? [])]
      .some(text => text?.toLowerCase().includes(needle));
  });
  const last = Math.max(0, Math.ceil(visible.length / perPage) - 1);
  const current = Math.min(page, last);
  const start = current * perPage;
  function changePage(next: number) {
    setPage(next);
    expand(null);
  }
  function reset(next: BatchFilter, text: string) {
    changePage(0);
    onFilter(next, text);
  }

  return (
    <div className="mt-4">
      <div className="flex flex-wrap items-center gap-2">
        {(Object.keys(filters) as BatchFilter[]).map(key => (
          <button key={key} type="button" aria-pressed={filter === key} onClick={() => reset(key, query)}
            className="focus-ring inline-flex h-8 items-center gap-2 rounded-md border px-2.5 text-xs font-medium"
            style={{ borderColor: filter === key ? "var(--ink)" : "var(--line)",
              background: filter === key ? "var(--ink)" : "transparent",
              color: filter === key ? "var(--panel)" : key === "review" ? "var(--warn)" : "var(--ink)" }}>
            {filters[key]} <span className="tabular-nums">{key === "all" ? groups.length : groups.filter(g => g.status === key).length}</span>
          </button>
        ))}
        <label className="relative w-full sm:ml-auto sm:w-56">
          <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
          <Input type="search" aria-label="Buscar no lote" placeholder="Produto ou SKU" value={query}
            className="h-9 w-full pl-8 text-sm" onChange={event => reset(filter, event.target.value)} />
        </label>
      </div>
      <div className="mt-3 divide-y divide-[var(--line)] rounded-md border border-[var(--line)]">
        {visible.slice(start, start + perPage).map(group => {
          const open = expanded === group.productId;
          return (
            <div key={group.productId}>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3 py-2">
                <button type="button" className="focus-ring flex min-w-0 flex-1 basis-48 items-center gap-2 text-left"
                  aria-expanded={open} onClick={() => expand(open ? null : group.productId)}>
                  {open ? <ChevronDown size={16} className="shrink-0" /> : <ChevronRight size={16} className="shrink-0" />}
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium" title={group.name}>{group.name}</span>
                    <span className="block text-xs text-[var(--muted)]">
                      {group.sku || "Sem SKU"}{group.variants > 0 && ` · ${group.variants} ${group.variants === 1 ? "variação" : "variações"}`}
                    </span>
                  </span>
                </button>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  {group.destinations.map(row => (
                    <div key={row.market} className="flex w-36 items-center gap-2">
                      <MarketplaceLogo marketplace={row.market} />
                      {row.error ? (
                        <button type="button" aria-label={`Revisar ${markets[row.market]} de ${group.name}`}
                          onClick={() => expand(open ? null : group.productId)}
                          className="focus-ring py-1.5 font-medium text-[var(--warn)] underline underline-offset-2">Revisar</button>
                      ) : isReady(row) ? (
                        <label className="flex items-center gap-2 py-1.5 font-semibold tabular-nums" title={markets[row.market]}>
                          {enabled && <input type="checkbox" aria-label={`Enviar ${row.name} (${group.sku || group.productId}) para ${markets[row.market]}`}
                            disabled={busy} checked={!row.skip} onChange={() => toggle(row)} />}
                          <span className={row.skip ? "text-[var(--muted)] line-through" : ""}>
                            {row.changes?.[0] ? money(row.changes[0].after / 100) : "—"}
                          </span>
                        </label>
                      ) : <span className="font-medium text-[var(--ok)]">
                        <span className="sr-only">{markets[row.market]} </span>
                        {row.sent ? "Confirmado no Bling" : "Já atualizado"}
                      </span>}
                    </div>
                  ))}
                </div>
              </div>
              {open && (
                <div className="divide-y divide-[var(--line)] bg-[var(--panel-inset)] px-4 text-xs">
                  {group.destinations.map(row => (
                    <div key={row.market} className="py-3">
                      <p className="font-semibold">{markets[row.market]}{row.store && " · Loja " + row.store}</p>
                      {row.error && <p className="mt-1 text-[var(--warn)]">{row.error}</p>}
                      {row.priceChange && <a className="mt-1 inline-block font-medium text-[var(--accent)] underline"
                        href={`/precificacao?marketplace=${row.market}&ajuste=${encodeURIComponent(row.productId)}#ajuste-${encodeURIComponent(row.productId)}`}>
                        Rever preço
                      </a>}
                      {row.recoveryId && onCheck && <BlingRecovery row={row} enabled={enabled} busy={busy} onCheck={onCheck} />}
                      {!row.error && row.changes?.map(change => (
                        <div key={change.sku} className="mt-1.5 flex flex-wrap justify-between gap-x-3 gap-y-1">
                          <span className="text-[var(--muted)]">{change.sku} · {change.code} · {change.state}</span>
                          <span className="tabular-nums">{money(change.before / 100)} → <strong>{money(change.after / 100)}</strong></span>
                        </div>
                      ))}
                      {row.market === "mercado_livre" && row.skus && row.skus.length > 1 &&
                        <p className="mt-1.5 text-[var(--muted)]">Variações · {row.skus.slice(1).join(", ")}</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {!visible.length && <p className="p-4 text-center text-sm text-[var(--muted)]">Nenhum produto neste filtro.</p>}
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
        {(filter !== "all" || query) && <button type="button" onClick={() => reset("all", "")}
          className="focus-ring font-medium text-[var(--accent)] underline">Ver lote completo</button>}
        {last > 0 && <>
          <span className="ml-auto tabular-nums text-[var(--muted)]">{start + 1}–{Math.min(start + perPage, visible.length)} de {visible.length} produtos</span>
          <button type="button" disabled={!current} onClick={() => changePage(current - 1)} className="focus-ring p-1 disabled:opacity-40">Anterior</button>
          <button type="button" disabled={current === last} onClick={() => changePage(current + 1)} className="focus-ring p-1 disabled:opacity-40">Próxima</button>
        </>}
      </div>
    </div>
  );
}
