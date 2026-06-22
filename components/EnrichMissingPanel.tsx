"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles, Wand2 } from "lucide-react";
import { Button, Card } from "@/components/ui";

interface Proposal {
  key: string;
  label: string;
  value: string;
  source: "anuncio" | "ia";
}

// Preenche campos vazios da planilha (peso, medidas, NCM, marca...) a partir da
// ficha do anuncio casado; o que faltar, a IA estima (marcado como estimado).
// Mostra preview e so grava o que o usuario manter selecionado.
// `bare`: sem o Card/cabecalho proprios (para usar dentro de uma secao recolhivel,
// que ja fornece a moldura e o titulo - evita card-dentro-de-card).
export function EnrichMissingPanel({ productId, bare = false }: { productId: string; bare?: boolean }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function analyze() {
    setLoading(true);
    setError("");
    setMessage("");
    setProposals(null);
    try {
      const res = await fetch(`/api/products/${productId}/enrich`);
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao analisar.");
      const list: Proposal[] = data.proposals || [];
      setProposals(list);
      setChecked(Object.fromEntries(list.map((p) => [p.key, true])));
      if (!list.length) setMessage(data.complete ? "Planilha ja esta completa para estes campos." : "Nada para preencher.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao analisar.");
    } finally {
      setLoading(false);
    }
  }

  async function apply() {
    const accepted = (proposals || []).filter((p) => checked[p.key]);
    if (!accepted.length) return;
    setApplying(true);
    setError("");
    try {
      const res = await fetch(`/api/products/${productId}/enrich`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ accepted })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao aplicar.");
      setMessage(`${data.applied} campo(s) preenchido(s) na planilha.`);
      setProposals(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao aplicar.");
    } finally {
      setApplying(false);
    }
  }

  const content = (
    <>
      {!bare && (
        <div className="mb-1 flex items-center gap-2">
          <Wand2 size={18} className="text-slate-500" />
          <h2 className="text-base font-semibold">Preencher dados faltantes</h2>
        </div>
      )}
      <p className="mb-3 text-sm text-slate-600">
        Completa campos vazios da planilha (peso, medidas, NCM, marca...) a partir da ficha do anuncio casado; o que faltar, a IA estima
        (marcado como <span className="font-medium">estimado</span>). Nao sobrescreve o que ja esta preenchido.
      </p>

      {!proposals && (
        <Button onClick={analyze} disabled={loading}>
          {loading ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} Analisar campos vazios
        </Button>
      )}

      {proposals && proposals.length > 0 && (
        <div className="space-y-2">
          {proposals.map((p) => (
            <label key={p.key} className="flex items-center gap-3 rounded-md border border-slate-200 px-3 py-2">
              <input
                type="checkbox"
                checked={checked[p.key] ?? false}
                onChange={(e) => setChecked((prev) => ({ ...prev, [p.key]: e.target.checked }))}
                className="h-4 w-4"
              />
              <span className="flex-1 text-sm">
                <span className="font-medium text-slate-800">{p.label}:</span> <span className="text-slate-900">{p.value}</span>
              </span>
              {p.source === "anuncio" ? (
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">do anuncio</span>
              ) : (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-700">~ estimado (IA)</span>
              )}
            </label>
          ))}
          <div className="flex items-center gap-2 pt-1">
            <Button onClick={apply} disabled={applying || !proposals.some((p) => checked[p.key])}>
              {applying ? <Loader2 size={15} className="animate-spin" /> : <Wand2 size={15} />} Aplicar selecionados
            </Button>
            <Button variant="ghost" onClick={() => setProposals(null)} disabled={applying}>
              Cancelar
            </Button>
          </div>
        </div>
      )}

      {message && <p className="mt-2 text-sm font-medium text-emerald-700">{message}</p>}
      {error && <p className="mt-2 text-sm font-medium text-red-600">{error}</p>}
    </>
  );

  return bare ? <div>{content}</div> : <Card className="p-5">{content}</Card>;
}
