"use client";

import { useMemo, useState } from "react";
import { Check, ExternalLink, RotateCcw, Search, X } from "lucide-react";
import { Button } from "@/components/ui";
import { money } from "@/lib/utils";

type Competitor = {
  id: string;
  mlItemId: string | null;
  title: string | null;
  price: number | null;
  permalink: string | null;
  imageUrl: string | null;
  freeShipping: boolean;
  listingTypeId: string | null;
  isValidForPricing: boolean;
  reviewStatus: string;
  suspectReason: string | null;
};

export function PricingCompetitorReview({
  productResultId,
  productName,
  competitors
}: {
  productResultId: string;
  productName: string;
  competitors: Competitor[];
}) {
  const defaultSelected = useMemo(() => competitors.filter((item) => item.isValidForPricing && !item.suspectReason).map((item) => item.id), [competitors]);
  const nonSuspect = useMemo(() => competitors.filter((item) => !item.suspectReason).map((item) => item.id), [competitors]);
  const pending = useMemo(() => competitors.filter((item) => item.reviewStatus === "pending").map((item) => item.id), [competitors]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(defaultSelected));
  const [loading, setLoading] = useState(false);
  const [browserLoading, setBrowserLoading] = useState(false);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function save() {
    if (selected.size === 0 && competitors.length > 0) {
      const confirmed = window.confirm("Nenhum concorrente foi selecionado. Isso deixara todos fora do calculo. Continuar?");
      if (!confirmed) return;
    }
    setLoading(true);
    await fetch("/api/pricing/competitors/review", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ productResultId, validCompetitorIds: Array.from(selected) })
    });
    window.location.reload();
  }

  async function searchInBrowser() {
    setBrowserLoading(true);
    setBrowserError(null);
    try {
      const url = `https://api.mercadolibre.com/sites/MLB/search?q=${encodeURIComponent(productName)}&limit=20`;
      const response = await fetch(url, { headers: { accept: "application/json" } });
      if (!response.ok) {
        throw new Error(`Mercado Livre retornou HTTP ${response.status}`);
      }
      const data = await response.json();
      const results = Array.isArray(data.results) ? data.results : [];
      if (!results.length) {
        throw new Error("Nenhum resultado retornado pelo Mercado Livre.");
      }
      await fetch("/api/pricing/competitors/browser-search", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ productResultId, competitors: results })
      });
      window.location.reload();
    } catch (error) {
      setBrowserError(error instanceof Error ? error.message : "Busca no navegador falhou.");
    } finally {
      setBrowserLoading(false);
    }
  }

  async function openMercadoLivreSearch() {
    const tokenResponse = await fetch("/api/auth/extension-token");
    const tokenData = await tokenResponse.json().catch(() => ({}));
    if (!tokenResponse.ok || !tokenData.token) {
      setBrowserError("Falha ao gerar o token da extensao. Recarregue a pagina.");
      return;
    }
    const baseUrl = `https://lista.mercadolivre.com.br/${encodeURIComponent(productName).replaceAll("%20", "-")}`;
    const callbackUrl = `${window.location.origin}/api/pricing/competitors/browser-search?token=${encodeURIComponent(tokenData.token)}`;
    const hash = new URLSearchParams({
      tmPricingResultId: productResultId,
      tmPricingCallback: callbackUrl
    });
    window.open(`${baseUrl}#${hash.toString()}`, "_blank", "noopener,noreferrer");
  }

  return (
    <div className="mt-2">
      <button type="button" className="text-xs font-medium text-blue-700 hover:underline" onClick={() => setOpen(true)}>
        Revisar concorrentes ({competitors.length})
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="flex max-h-[88vh] w-full max-w-6xl flex-col rounded-lg bg-white dark:bg-slate-900 shadow-xl">
            <div className="flex items-start gap-4 border-b border-slate-200 dark:border-slate-700 p-4">
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">Revisar concorrentes</h3>
                <p className="mt-1 truncate text-sm text-slate-600 dark:text-slate-300">{productName}</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{selected.size} selecionados de {competitors.length}</p>
              </div>
              <button type="button" className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800" onClick={() => setOpen(false)} aria-label="Fechar">
                <X size={16} />
              </button>
            </div>

            <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-700 p-3">
          <Button className="h-8 px-2 text-xs" variant="secondary" onClick={searchInBrowser} disabled={browserLoading}>
            {browserLoading ? <RotateCcw size={13} className="animate-spin" /> : <Search size={13} />}
            Buscar no navegador
          </Button>
          <button type="button" className="inline-flex h-8 items-center gap-1 rounded-md border border-slate-200 dark:border-slate-700 px-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800" onClick={openMercadoLivreSearch}>
            <ExternalLink size={12} />
            Abrir ML
          </button>
          <Button className="h-8 px-2 text-xs" variant="secondary" onClick={() => setSelected(new Set(competitors.map((item) => item.id)))}>Selecionar todos exibidos</Button>
          <Button className="h-8 px-2 text-xs" variant="secondary" onClick={() => setSelected(new Set(pending.length ? pending : nonSuspect))}>Selecionar pendentes</Button>
          <Button className="h-8 px-2 text-xs" variant="ghost" onClick={() => setSelected(new Set())}>Limpar</Button>
          <Button className="h-8 px-2 text-xs" onClick={save} disabled={loading}>
            {loading ? <RotateCcw size={13} className="animate-spin" /> : <Check size={13} />}
            Salvar e recalcular
          </Button>
            </div>

            {browserError && <div className="mx-4 mt-3 rounded-md border border-amber-200 bg-amber-50 px-2 py-1 text-xs text-amber-800">{browserError}</div>}

            <div className="overflow-auto p-4">
              {!competitors.length && <div className="text-sm text-slate-500 dark:text-slate-400">Sem concorrentes salvos</div>}
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {competitors.map((competitor, index) => {
            const checked = selected.has(competitor.id);
            return (
              <label key={`${competitor.mlItemId || index}`} className={`grid min-h-[132px] cursor-pointer grid-cols-[22px_72px_1fr] gap-3 rounded-md border p-3 text-xs ${
                checked
                  ? "border-emerald-200 bg-emerald-50"
                  : competitor.suspectReason
                    ? "border-amber-200 bg-amber-50"
                    : "border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
              }`}>
                <input type="checkbox" checked={checked} onChange={() => toggle(competitor.id)} className="mt-6 h-4 w-4" />
                <div className="flex h-[72px] w-[72px] items-center justify-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                  {competitor.imageUrl ? (
                    <img src={competitor.imageUrl} alt="" className="h-full w-full object-contain" />
                  ) : (
                    <span className="text-[10px] text-slate-400 dark:text-slate-500">Sem foto</span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="font-medium text-slate-800 dark:text-slate-200">{competitor.title || competitor.mlItemId || "Concorrente sem titulo"}</div>
                  <div className="mt-1 text-slate-600 dark:text-slate-300">
                    {money(competitor.price)} · {competitor.listingTypeId || "-"} · {competitor.freeShipping ? "Frete gratis" : "Sem frete gratis"}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400">
                    {competitor.mlItemId && <span>Item: {competitor.mlItemId}</span>}
                    {competitor.suspectReason && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-medium text-amber-800">{competitor.suspectReason}</span>}
                    {competitor.reviewStatus === "pending" && <span className="rounded-full bg-slate-100 dark:bg-slate-800 px-2 py-0.5 font-medium text-slate-700 dark:text-slate-300">Pendente</span>}
                    {competitor.reviewStatus === "valid" && <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-medium text-emerald-800">Aprovado</span>}
                    {competitor.reviewStatus === "invalid" && <span className="rounded-full bg-red-100 px-2 py-0.5 font-medium text-red-800">Nao usado</span>}
                    {competitor.permalink && <a className="inline-flex items-center gap-1 text-blue-700 hover:underline" href={competitor.permalink} target="_blank" onClick={(event) => event.stopPropagation()}><ExternalLink size={12} /> Abrir</a>}
                  </div>
                </div>
              </label>
            );
          })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
