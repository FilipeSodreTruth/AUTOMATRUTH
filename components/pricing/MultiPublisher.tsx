"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Panel } from "@/components/hud";
import { Button } from "@/components/ui";
import { MarketplaceLogo, type PricingMarketplace as Market } from "@/components/PricingMarketplaceTabs";
import { markets } from "@/lib/portal-pricing";
import { BlingBatchReview, isReady, type BatchFilter, type BatchRow as Row } from "./BlingBatchReview";

type Props = {
  projectId: string;
  market: Market;
  products: { id: string; name: string; sku?: string | null }[];
  enabled: boolean;
};
const channels = ["mercado_livre", "shopee", "tiktok"] as const;

export function BatchShortcut({ count }: { count: number }) {
  if (!count) return null;
  return <Button variant="secondary" className="h-9" onClick={() => {
    const panel = document.getElementById("precos-bling");
    panel?.focus({ preventScroll: true });
    panel?.scrollIntoView({ block: "start" });
  }}>Ver lote no Bling · {count}</Button>;
}

export function MultiPublisher(props: Props) {
  const key = JSON.stringify([props.projectId, props.market, props.enabled, props.products.map(p => p.id)]);
  return <Queue key={key} {...props} />;
}

function Queue({ projectId, market, products, enabled }: Props) {
  const [selected, select] = useState<Market[]>([market]);
  const [rows, setRows] = useState<Row[]>([]);
  const [ack, acknowledge] = useState(false);
  const [phase, setPhase] = useState<"preview" | "send" | "review" | null>(null);
  const [progress, setProgress] = useState(0);
  const [notice, setNotice] = useState("");
  const running = useRef(false);
  const stop = useRef(false);
  const [filter, setFilter] = useState<BatchFilter>("all");
  const [query, setQuery] = useState("");
  const filtered = filter !== "all" || !!query;
  function resetFilters(filter: BatchFilter, query: string) {
    setFilter(filter);
    setQuery(query);
    acknowledge(false);
  }
  const pending = rows.filter(row => isReady(row) && !row.skip);
  const sending = new Set(pending.map(row => row.productId));
  const productCount = sending.size;
  const partial = new Set(rows.filter(row => sending.has(row.productId) &&
    (row.error || (isReady(row) && row.skip))).map(row => row.productId)).size;
  const autoSync = pending.some(row => row.market === "mercado_livre");
  const count = selected.length * products.length;
  useEffect(() => () => { stop.current = true; }, []);

  function toggle(channel: Market) {
    select(selected.includes(channel) ? selected.filter(c => c !== channel) : [...selected, channel]);
    setRows([]);
    resetFilters("all", "");
    setNotice("");
  }

  async function request(body: object) {
    const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/bling-prices/multi`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    return response.json();
  }

  async function check(row: Row, close: boolean) {
    if (running.current || !row.recoveryId || (close && (!enabled || !row.review))) return;
    running.current = true;
    setPhase("review");
    setNotice("");
    acknowledge(false);
    function replace(next: Row) {
      setRows(current => current.map(r => r === row ? next : r));
    }
    try {
      const data = await request(close
        ? { action: "resolve", planId: row.recoveryId, prices: row.review?.prices, checked: true }
        : { action: "review", planId: row.recoveryId });
      if (data.ok && close && data.resolved) {
        const matches = data.outcome === "confirmed";
        replace({ ...row, planId: undefined, recoveryId: undefined, review: undefined, sent: matches,
          error: matches ? undefined : "Conferência encerrada com diferença. Gere outra prévia para enviar." });
        setNotice("Conferência registrada. Nenhum preço foi reenviado.");
      } else if (data.ok && !close && data.review) {
        replace({ ...row, review: data.review, error: "Envio sem confirmação. Compare os valores antes de encerrar." });
      } else {
        replace({ ...row, review: undefined, error: data.error || "Refaça a conferência de vínculos." });
      }
    } catch {
      replace({ ...row, review: undefined, error: "Sem resposta. Confira os vínculos novamente." });
    } finally {
      running.current = false;
      setPhase(null);
    }
  }

  async function run(action: "preview" | "send") {
    if (running.current || !count || (action === "send" && (!enabled || filtered || !pending.length || (autoSync && !ack)))) return;
    running.current = true;
    stop.current = false;
    setPhase(action);
    setNotice("");
    acknowledge(false);
    const items: Row[] = action === "preview" ? [] : [...rows];
    try {
      if (action === "preview") {
        setRows([]);
        setProgress(0);
        resetFilters("all", "");
        for (const product of products) {
          for (const channel of selected) {
            if (stop.current) {
              setNotice("Consulta interrompida. Refaça a conferência para enviar.");
              return;
            }
            const data = await request({ action, productId: product.id, market: channel });
            const target = { market: channel, productId: product.id, sku: product.sku };
            items.push(data.ok ? { ...data, ...target } :
              { ...target, name: product.name, recoveryId: data.recoveryId, priceChange: data.priceChange, error: data.error || "Conferência indisponível." });
            setProgress(items.length);
          }
        }
        setRows(items);
      } else {
        for (const row of pending) {
          if (stop.current) return;
          const data = await request({ action, planId: row.planId, ...(row.market === "mercado_livre" ? { acknowledgeSync: ack } : {}) });
          items[items.indexOf(row)] = data.ok && data.sent ? { ...row, sent: true } :
            { ...row, recoveryId: data.recoveryId, priceChange: data.priceChange, error: data.error || "Confira o resultado no Bling." };
          setRows([...items]);
          if (data.priceChange) continue;
          if (!data.ok || !data.sent) {
            setNotice("Envio interrompido. Confira o resultado antes de continuar.");
            return;
          }
        }
      }
    } catch {
      setNotice(action === "send" ? "Envio sem resposta. Use Conferir vínculos para consultar a pendência antes de continuar." : "Falha na consulta. Refaça a conferência.");
      if (action === "send") setRows(items.map(r => isReady(r) ? { ...r, error: "Confira o resultado no Bling." } : r));
    } finally {
      setPhase(null);
      running.current = false;
    }
  }

  return (
    <Panel id="precos-bling" tabIndex={-1} variant="flat" className="mt-4 scroll-mt-20 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-semibold">Preços no Bling</h3>
          <p className="mt-1 text-xs text-[var(--muted)]">
            {products.length === 1 ? "1 produto selecionado" : products.length + " produtos selecionados"} · Mesmo preço para todas as variações em cada loja
          </p>
        </div>
        <Button disabled={!count || phase !== null} onClick={() => void run("preview")}>
          {phase === "preview" && <Loader2 size={15} className="animate-spin" />} Conferir vínculos
        </Button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {channels.map(channel => (
          <button key={channel} type="button" aria-pressed={selected.includes(channel)} disabled={!!phase}
            onClick={() => toggle(channel)} className="focus-ring inline-flex items-center gap-2 rounded-md border px-3 py-2 text-sm"
            style={{ borderColor: selected.includes(channel) ? "var(--accent)" : "var(--line)" }}>
            <MarketplaceLogo marketplace={channel} />{markets[channel]}
            {selected.includes(channel) && <Check size={15} className="text-[var(--accent)]" />}
          </button>
        ))}
      </div>
      {!rows.length && <p className="mt-3 text-xs text-[var(--muted)]">Confira os preços aprovados na última rodada. O envio exige confirmação.</p>}
      {!enabled && <p className="mt-2 text-xs text-[var(--warn)]">Somente consulta · envio desabilitado neste projeto.</p>}
      {rows.length > 0 && phase !== "preview" && (
        <BlingBatchReview onCheck={check} rows={rows} enabled={enabled} busy={!!phase} query={query} filter={filter}
          onFilter={resetFilters} toggle={row => {
            acknowledge(false);
            setRows(rows.map(r => r === row ? { ...r, skip: !r.skip } : r));
          }} />
      )}
      {phase === "review" && <p role="status" className="mt-3 text-sm">Consultando o Bling…</p>}
      {phase && phase !== "review" && <div className="mt-3 flex items-center gap-3 text-sm" role="status">
        {phase === "preview" ? `Conferindo vínculos · ${progress} de ${count}` : "Enviando preços…"}
        <button type="button" className="focus-ring underline" onClick={() => {
          stop.current = true;
          setNotice("Interrupção solicitada. O item em andamento pode ser concluído.");
        }}>Parar após este item</button>
      </div>}
      {notice && <p className="mt-3 text-sm text-[var(--warn)]" role="alert">{notice}</p>}
      {enabled && !phase && pending.length > 0 && (
        <p className="mt-3 text-sm font-medium">
          {productCount === 1 ? "1 produto" : productCount + " produtos"} para envio no lote completo
          {selected.map(channel => {
            const n = pending.filter(row => row.market === channel).length;
            return n ? <span key={channel} className="text-[var(--muted)]"> · {markets[channel]} ({n})</span> : null;
          })}
        </p>
      )}
      {enabled && !phase && partial > 0 && (
        <p className="mt-1 text-xs text-[var(--warn)]">
          {partial === 1 ? "1 produto com envio parcial" : partial + " produtos com envio parcial"} · Lojas com pendência ou desmarcadas ficam de fora.
        </p>
      )}
      {enabled && !phase && pending.length > 0 && filtered && (
        <p className="mt-2 text-xs text-[var(--muted)]">Volte ao lote completo para confirmar o envio de todas as páginas.</p>
      )}
      {enabled && !phase && pending.length > 0 && !filtered && (
        <div className="mt-4 space-y-3">
          {autoSync && <label className="flex items-start gap-2 text-sm text-[var(--warn)]">
            <input type="checkbox" className="mt-1" aria-label="Entendi a sincronização automática" checked={ack}
              onChange={e => acknowledge(e.target.checked)} />
            Entendi que salvar o preço no Bling pode sincronizar o anúncio automaticamente com o Mercado Livre.
          </label>}
          <Button disabled={autoSync && !ack} onClick={() => void run("send")}>
            Confirmar envio ao Bling · {productCount} {productCount === 1 ? "produto" : "produtos"}
          </Button>
        </div>
      )}
    </Panel>
  );
}
