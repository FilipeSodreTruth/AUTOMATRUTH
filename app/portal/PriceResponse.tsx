import { useState } from "react";
import type { Price, PriceReview } from "@/lib/portal-pricing";
import { Platform } from "./Brand";

export type SaveReviews = (responses: PriceReview[]) => void;

export function PriceResponse({ rows, productId, save, onReviewDrafts }: {
  rows: Price[]; productId: string; save?: SaveReviews; onReviewDrafts?: () => void
}) {
  const [choice, choose] = useState<"approved" | "changes" | null>(null);
  const [versions, select] = useState<string[]>([]);
  const [comment, write] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState("");
  const changes = rows.filter(r => r.review?.decision === "changes");
  const pending = rows.filter(r => r.review && !r.review.decision);
  const count = rows[0]?.variantCount ?? 0;
  const selected = pending.filter(r => versions.includes(r.review!.version));
  function start(action: typeof choice) {
    choose(action);
    select(pending.map(r => r.review!.version));
    write("");
    fail("");
  }
  async function send() {
    if (!choice || !save || !selected.length || busy) return;
    const reason = choice === "changes" ? comment.trim() : undefined;
    setBusy(true);
    fail("");
    try {
      const proposals = selected.map(r => ({ market: r.market, version: r.review!.version }));
      const result = await fetch(location.pathname.replace(/\/$/, "") + "/precos", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, proposals, decision: choice, comment: reason })
      });
      if (result.status === 409) throw Error("Proposta alterada ou já respondida. Atualize a vitrine para conferir.");
      if (result.status === 403) throw Error("Acesso indisponível. Entre novamente na vitrine.");
      if (!result.ok || !(await result.json()).ok) throw Error("Não foi possível salvar. Tente novamente.");
      save(proposals.map(p => ({ version: p.version, decision: choice, comment: reason })));
      start(null);
    } catch (e) {
      fail(e instanceof Error ? e.message : "Confira a conexão e tente novamente.");
    } finally {
      setBusy(false);
    }
  }
  const primary = "rounded-full bg-[var(--accent)] px-4 py-2 font-medium text-[var(--accent-ink)] disabled:opacity-50";
  const secondary = "rounded-full border border-[var(--line-neutral)] px-4 py-2 hover:border-[var(--accent)]";
  return <div className="grid gap-3 text-sm">
    {count > 0 && <p>O preço de cada plataforma vale para {count === 1 ? "a variação" : "as " + count + " variações"} deste produto.</p>}
    {save && changes.length > 0 && <div role="status">
      <p className="font-semibold text-[var(--ok)]">Pedido de ajuste de preço enviado à equipe</p>
      {onReviewDrafts && <p className="mt-1">Os ajustes de cadastro ainda estão em rascunho.{" "}
        <button type="button" className="font-medium text-[var(--accent)] underline" onClick={onReviewDrafts}>Conferir rascunhos do cadastro</button>
      </p>}
    </div>}
    {changes.map(r => <div key={r.market}
      className="rounded-xl border border-[var(--line)] p-3">
      <Platform market={r.market}/>{!save && " · Ajuste solicitado"}
      <p className="mt-1 whitespace-pre-wrap break-words">{r.review?.comment}</p>
    </div>)}
    {save && pending.length > 0 && (!choice ? <div className="flex flex-wrap gap-2">
      <button className={primary} onClick={() => start("approved")}>Aprovar preços</button>
      <button className={secondary} onClick={() => start("changes")}>Pedir ajuste de preço</button>
    </div> : <fieldset disabled={busy} className="grid min-w-0 gap-3 rounded-xl border border-[var(--line)] p-4">
      <p className="font-semibold">{choice === "changes" ? "Quais preços precisam de ajuste?" : "Quais preços você aprova?"}</p>
      {pending.map(row => {
        const id = row.review!.version;
        return <label key={id} className="flex cursor-pointer flex-wrap items-center gap-2">
          <input type="checkbox" checked={versions.includes(id)} onChange={e =>
            select(e.target.checked ? [...versions, id] : versions.filter(v => v !== id))}/>
          <Platform market={row.market} type={row.type}/>
          <strong className="ml-auto">{row.price.toLocaleString("pt-BR", { style:"currency", currency:"BRL" })}</strong>
        </label>;
      })}
      {choice === "changes" && <label>O que precisa mudar?
        <textarea required maxLength={1000} value={comment} onChange={e => write(e.target.value)}
          placeholder="Ex. Rever o frete na Shopee" className="mt-1 block w-full rounded-lg border border-[var(--line)] bg-transparent p-2"/>
      </label>}
      <p className="text-xs text-[var(--muted)]">
        {choice === "changes" ? "Ao confirmar, a equipe recebe o pedido de preço na hora." : "A aprovação vale para esta versão dos preços."}
        {onReviewDrafts && " Os ajustes de cadastro são enviados separadamente."} Nenhum anúncio será publicado ou alterado.
      </p>
      {error && <p role="alert" className="text-[var(--warn)]">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button className={primary} disabled={busy || !selected.length || (choice === "changes" && !comment.trim())} onClick={send}>
          {busy ? "Salvando…" : choice === "changes" ? "Enviar pedido" : "Confirmar aprovação"} ({selected.length})
        </button>
        <button className={secondary} onClick={() => start(null)}>Cancelar</button>
      </div>
    </fieldset>)}
  </div>;
}
