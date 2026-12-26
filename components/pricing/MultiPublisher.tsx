"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { Panel } from "@/components/hud";
import { Button } from "@/components/ui";
import { MarketplaceLogo, type PricingMarketplace as Market } from "@/components/PricingMarketplaceTabs";
import { markets } from "@/lib/portal-pricing";
import { money } from "@/lib/utils";
import type { Change } from "@/lib/bling-multi";

type Props = {
  projectId: string;
  market: Market;
  products: { id: string; name: string }[];
  enabled: boolean;
};
type Row = {
  name: string;
  market: Market;
  planId?: string;
  changes?: Change[];
  skus?: string[];
  store?: number;
  error?: string;
  sent?: boolean;
  skip?: boolean;
};
const channels = ["mercado_livre", "shopee", "tiktok"] as const;

export function MultiPublisher(props: Props) {
  const key = JSON.stringify([props.projectId, props.market, props.enabled, props.products.map(p => p.id)]);
  return <Queue key={key} {...props} />;
}

function Queue({ projectId, market, products, enabled }: Props) {
  const [selected, select] = useState<Market[]>([market]);
  const [rows, setRows] = useState<Row[]>([]);
  const [ack, acknowledge] = useState(false);
  const [phase, setPhase] = useState<"preview" | "send" | null>(null);
  const [notice, setNotice] = useState("");
  const running = useRef(false);
  const stop = useRef(false);
  const isReady = (row: Row) => Boolean(row.planId && !row.sent && !row.error);
  const pending = rows.filter(row => isReady(row) && !row.skip);
  const autoSync = pending.some(row => row.market === "mercado_livre");
  const count = selected.length * products.length;
  useEffect(() => () => { stop.current = true; }, []);

  function toggle(channel: Market) {
    select(selected.includes(channel) ? selected.filter(c => c !== channel) : [...selected, channel]);
    setRows([]);
    acknowledge(false);
    setNotice("");
  }

  async function request(body: object) {
    const response = await fetch(`/api/projects/${encodeURIComponent(projectId)}/bling-prices/multi`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    });
    return response.json();
  }

  async function run(action: "preview" | "send") {
    if (running.current || !count || (action === "send" && (!enabled || !pending.length || (autoSync && !ack)))) return;
    running.current = true;
    stop.current = false;
    setPhase(action);
    setNotice("");
    acknowledge(false);
    const items: Row[] = action === "preview" ? [] : [...rows];
    try {
      if (action === "preview") {
        setRows([]);
        for (const product of products) {
          for (const channel of selected) {
            if (stop.current) return;
            const data = await request({ action, productId: product.id, market: channel });
            items.push(data.ok ? { ...data, market: channel } :
              { market: channel, name: product.name, error: data.error || "Conferência indisponível." });
            setRows([...items]);
          }
        }
      } else {
        for (const row of pending) {
          if (stop.current) return;
          const data = await request({ action, planId: row.planId, ...(row.market === "mercado_livre" ? { acknowledgeSync: ack } : {}) });
          items[items.indexOf(row)] = data.ok && data.sent ? { ...row, sent: true } :
            { ...row, error: data.error || "Confira o resultado no Bling." };
          setRows([...items]);
          if (!data.ok || !data.sent) {
            setNotice("Envio interrompido. Confira o resultado antes de continuar.");
            return;
          }
        }
      }
    } catch {
      setNotice(action === "send" ? "Envio sem resposta. Confira a situação no Bling antes de continuar." : "Falha na consulta. Refaça a conferência.");
      if (action === "send") setRows(items.map(r => isReady(r) ? { ...r, error: "Confira o resultado no Bling." } : r));
    } finally {
      setPhase(null);
      running.current = false;
    }
  }

  return (
    <Panel variant="flat" className="mt-4 p-4">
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
      <p className="mt-3 text-xs text-[var(--muted)]">A conferência usa os preços aprovados na última rodada de cada plataforma. Nenhum preço é enviado nessa etapa.</p>
      {!enabled && <p className="mt-2 text-xs text-[var(--warn)]">Somente consulta · envio desabilitado neste projeto.</p>}
      {rows.length > 0 && (
        <div className="mt-4 max-h-[50vh] overflow-y-auto rounded-md border border-[var(--line)]">
          {rows.map((row, index) => (
            <div key={index} className="border-b border-[var(--line)] p-3 text-sm last:border-0">
              <div className="flex flex-wrap items-center gap-2">
                {enabled && isReady(row) && <input type="checkbox" aria-label={`Enviar ${row.name} para ${markets[row.market]}`}
                  disabled={!!phase} checked={!row.skip} onChange={() => {
                    acknowledge(false);
                    setRows(rows.map(r => r === row ? { ...r, skip: !row.skip } : r));
                  }} />}
                <MarketplaceLogo marketplace={row.market} />
                <span className="font-medium">{markets[row.market]} · {row.name}</span>
                {row.store && <span className="text-xs text-[var(--muted)]">Loja {row.store}</span>}
                <span className="ml-auto text-xs font-medium" style={{ color: row.error ? "var(--warn)" : "var(--ok)" }}>
                  {row.error ?? (row.sent ? "Confirmado no Bling" : row.planId ? "Vínculo conferido" : "Preço já atualizado")}
                </span>
              </div>
              {row.changes?.map(change => (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1" key={change.sku}>
                  <span className="text-xs text-[var(--muted)]">
                    {change.sku} · {change.code} · {change.state}
                    {row.market === "mercado_livre" && row.skus && row.skus.length > 1 && " · Variações " + row.skus.slice(1).join(", ")}
                  </span>
                  <span className="tabular-nums">
                    {money(change.before / 100)} → <strong>{money(change.after / 100)}</strong>
                  </span>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      {phase && <div className="mt-3 flex items-center gap-3 text-sm" role="status">
        {phase === "preview" ? `Conferindo vínculos · ${rows.length} de ${count}` : "Enviando preços…"}
        <button type="button" className="focus-ring underline" onClick={() => {
          stop.current = true;
          setNotice("Interrupção solicitada. O item em andamento pode ser concluído.");
        }}>Parar após este item</button>
      </div>}
      {notice && <p className="mt-3 text-sm text-[var(--warn)]" role="alert">{notice}</p>}
      {enabled && !phase && pending.length > 0 && (
        <div className="mt-4 space-y-3">
          {autoSync && <label className="flex items-start gap-2 text-sm text-[var(--warn)]">
            <input type="checkbox" className="mt-1" aria-label="Entendi a sincronização automática" checked={ack}
              onChange={e => acknowledge(e.target.checked)} />
            Entendi que salvar o preço no Bling pode sincronizar o anúncio automaticamente com o Mercado Livre.
          </label>}
          <Button disabled={autoSync && !ack} onClick={() => void run("send")}>
            Confirmar envio ao Bling · {pending.length} {pending.length === 1 ? "destino" : "destinos"}
          </Button>
        </div>
      )}
    </Panel>
  );
}
