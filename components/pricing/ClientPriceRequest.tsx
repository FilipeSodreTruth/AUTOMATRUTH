"use client";

import { useState } from "react";
import type { PriceRequest } from "@/lib/client-price-requests";
import { markets } from "@/lib/portal-pricing";

export function ClientPriceRequest({ request, projectId, productId }: {
  request: PriceRequest; projectId?: string; productId?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState(false);
  const amount = (request.priceCents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  async function openPricing() {
    if (!projectId || !productId) return;
    setBusy(true);
    fail(false);
    try {
      const response = await fetch("/api/projects/select", {
        method:"POST", headers:{ "Content-Type":"application/json" }, body:JSON.stringify({ projectId })
      });
      if (!response.ok || (await response.json()).projectId !== projectId) throw Error();
      const query = new URLSearchParams({ marketplace: request.market, ajuste: productId });
      window.location.assign("/precificacao?" + query + "#ajuste-" + encodeURIComponent(productId));
    } catch {
      fail(true);
      setBusy(false);
    }
  }
  return <div id={!projectId && productId ? "ajuste-" + productId : undefined}
    className="my-2 flex scroll-mt-24 flex-wrap items-center gap-3 rounded-xl border border-[var(--line)] bg-[var(--panel-inset)] p-3 text-sm">
    <div className="min-w-0 flex-1 basis-52">
      <p className="font-semibold text-[var(--warn)]">Cliente pediu ajuste · {markets[request.market]} · {amount}</p>
      <p className="mt-1 whitespace-pre-wrap break-words">{request.comment}</p>
      {error && <p role="alert">Não foi possível abrir a precificação. Tente novamente.</p>}
    </div>
    {projectId && productId && <button type="button" onClick={openPricing} disabled={busy}
      aria-label={"Rever preço na plataforma " + markets[request.market]}
      className="rounded-full border border-[var(--line-neutral)] px-3 py-2 font-medium hover:border-[var(--accent)]">
      {busy ? "Abrindo…" : "Rever preço"}
    </button>}
  </div>;
}
