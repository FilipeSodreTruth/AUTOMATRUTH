"use client";

import { useState } from "react";
import { money } from "@/lib/utils";
import { Button } from "@/components/ui";
import type { BatchRow } from "./BlingBatchReview";

export function BlingRecovery({ row, enabled, busy, onCheck }: {
  row: BatchRow;
  enabled: boolean;
  busy: boolean;
  onCheck: (row: BatchRow, close: boolean) => void;
}) {
  const [checked, setChecked] = useState(false);
  const review = row.review;
  const variants = row.market === "mercado_livre" && review && review.skus.length > 1;
  return <div className="mt-2 space-y-2">
    <Button variant="secondary" disabled={busy} onClick={() => {
      setChecked(false);
      onCheck(row, false);
    }}>{review ? "Atualizar consulta" : "Conferir envio"}</Button>
    {review && <>
      <p>Loja {review.store} · A consulta não altera preços.</p>
      {review.changes.map((change, index) => {
        const price = review.prices[index];
        const matches = price === change.after;
        return <div key={change.sku} className="flex flex-wrap justify-between gap-1 tabular-nums">
          <span>{change.sku} · {change.code} · {change.state}</span>
          <span>Antes {money(change.before / 100)} · Previsto {money(change.after / 100)} · No Bling {money(price / 100)}</span>
          <strong style={{ color: matches ? "var(--ok)" : "var(--warn)" }}>{matches ? "Preço confere" : "Preço diferente"}</strong>
        </div>;
      })}
      {variants && <p className="text-[var(--warn)]">O valor consultado é o do anúncio. Confira também cada variação no Mercado Livre · {review.skus.slice(1).join(", ")}</p>}
      {enabled && <>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={checked} disabled={busy} onChange={e => setChecked(e.target.checked)} />
          Conferi os preços, as variações e a situação na loja. Entendo que encerrar não reenvia preços.
        </label>
        <Button disabled={!checked || busy} onClick={() => { setChecked(false); onCheck(row, true); }}>
          Encerrar pendência sem reenviar
        </Button>
      </>}
    </>}
  </div>;
}
