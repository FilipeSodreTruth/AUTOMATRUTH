"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, ExternalLink, RotateCcw, Search, X } from "lucide-react";
import { Button } from "@/components/ui";
import { Chip } from "@/components/hud";
import { money } from "@/lib/utils";
import { useShiftClickRange } from "@/components/useShiftClickRange";
import { loadSelectionIds, saveSelectionIds } from "@/lib/selection-storage";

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
  const selectionStorageKey = `automatruth:selecao:concorrentes:${productResultId}`;
  const [selected, setSelected] = useState<Set<string>>(() => {
    const stored = loadSelectionIds(selectionStorageKey);
    return new Set(stored.length ? stored : defaultSelected);
  });
  const range = useShiftClickRange<string>();

  useEffect(() => {
    saveSelectionIds(selectionStorageKey, [...selected]);
  }, [selectionStorageKey, selected]);
  const [loading, setLoading] = useState(false);
  const [browserLoading, setBrowserLoading] = useState(false);
  const [browserError, setBrowserError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  function toggle(id: string) {
    const checked = !selected.has(id);
    const ids = range.resolveRangeIds(id, competitors.map((item) => item.id));
    setSelected((prev) => {
      const next = new Set(prev);
      for (const rangeId of ids) {
        if (checked) next.add(rangeId);
        else next.delete(rangeId);
      }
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
      <button type="button" className="text-xs font-medium hover:underline" style={{ color: "var(--info)" }} onClick={() => setOpen(true)}>
        Revisar concorrentes ({competitors.length})
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "var(--overlay)" }}>
          <div className="flex max-h-[88vh] w-full max-w-6xl flex-col rounded-card border shadow-xl" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
            <div className="flex items-start gap-4 border-b p-4" style={{ borderColor: "var(--line)" }}>
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Revisar concorrentes</h3>
                <p className="mt-1 truncate text-sm" style={{ color: "var(--muted)" }}>{productName}</p>
                <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>{selected.size} selecionados de {competitors.length}</p>
              </div>
              <button
                type="button"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full border transition-colors hover:bg-[color:var(--line)]"
                style={{ borderColor: "var(--line)", color: "var(--ink)" }}
                onClick={() => setOpen(false)}
                aria-label="Fechar"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex flex-wrap gap-2 border-b p-3" style={{ borderColor: "var(--line)" }}>
          <Button className="h-8 px-2 text-xs" variant="secondary" onClick={searchInBrowser} disabled={browserLoading}>
            {browserLoading ? <RotateCcw size={13} className="animate-spin" /> : <Search size={13} />}
            Buscar no navegador
          </Button>
          <button
            type="button"
            className="inline-flex h-8 items-center gap-1 rounded-full border px-2 text-xs font-medium transition-colors hover:bg-[color:var(--line)]"
            style={{ borderColor: "var(--line)", color: "var(--ink)" }}
            onClick={openMercadoLivreSearch}
          >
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

            {browserError && (
              <div
                className="mx-4 mt-3 rounded-card border px-2 py-1 text-xs"
                style={{ borderColor: "color-mix(in srgb, var(--warn) 35%, transparent)", background: "color-mix(in srgb, var(--warn) 12%, transparent)", color: "var(--warn)" }}
              >
                {browserError}
              </div>
            )}

            <div className="overflow-auto p-4">
              {!competitors.length && <div className="text-sm" style={{ color: "var(--muted)" }}>Sem concorrentes salvos</div>}
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {competitors.map((competitor, index) => {
            const checked = selected.has(competitor.id);
            const cardStyle = checked
              ? { borderColor: "color-mix(in srgb, var(--ok) 35%, transparent)", background: "color-mix(in srgb, var(--ok) 10%, transparent)" }
              : competitor.suspectReason
                ? { borderColor: "color-mix(in srgb, var(--warn) 35%, transparent)", background: "color-mix(in srgb, var(--warn) 10%, transparent)" }
                : { borderColor: "var(--line)", background: "var(--bg)" };
            return (
              <label
                key={`${competitor.mlItemId || index}`}
                className="grid min-h-[132px] cursor-pointer grid-cols-[22px_72px_1fr] gap-3 rounded-control border p-3 text-xs"
                style={cardStyle}
              >
                <input type="checkbox" checked={checked} onClick={range.onCheckboxClick} onChange={() => toggle(competitor.id)} className="mt-6 h-4 w-4" />
                <div className="flex h-[72px] w-[72px] items-center justify-center rounded border" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
                  {competitor.imageUrl ? (
                    <img src={competitor.imageUrl} alt="" className="h-full w-full object-contain" />
                  ) : (
                    <span className="text-[10px]" style={{ color: "var(--muted)" }}>Sem foto</span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="font-medium" style={{ color: "var(--ink)" }}>{competitor.title || competitor.mlItemId || "Concorrente sem titulo"}</div>
                  <div className="mt-1 tabular-nums" style={{ color: "var(--muted)" }}>
                    {money(competitor.price)} · {competitor.listingTypeId || "-"} · {competitor.freeShipping ? "Frete gratis" : "Sem frete gratis"}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2" style={{ color: "var(--muted)" }}>
                    {competitor.mlItemId && <span>Item: <code className="font-mono">{competitor.mlItemId}</code></span>}
                    {competitor.suspectReason && <Chip tone="warn">{competitor.suspectReason}</Chip>}
                    {competitor.reviewStatus === "pending" && <Chip tone="muted">Pendente</Chip>}
                    {competitor.reviewStatus === "valid" && <Chip tone="ok">Aprovado</Chip>}
                    {competitor.reviewStatus === "invalid" && <Chip tone="danger">Não usado</Chip>}
                    {competitor.permalink && (
                      <a
                        className="inline-flex items-center gap-1 hover:underline"
                        style={{ color: "var(--info)" }}
                        href={competitor.permalink}
                        target="_blank"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <ExternalLink size={12} /> Abrir
                      </a>
                    )}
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
