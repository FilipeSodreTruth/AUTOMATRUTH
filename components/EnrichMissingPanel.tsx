"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles, Wand2 } from "lucide-react";
import { Panel } from "@/components/hud";
import { Button } from "@/components/ui";
import { useShiftClickRange } from "@/components/useShiftClickRange";

interface Proposal {
  key: string;
  label: string;
  value: string;
  source: "anuncio" | "ia";
}

// Preenche campos vazios da planilha (peso, medidas, NCM, marca...) a partir da
// ficha do anuncio casado; o que faltar, a IA estima (marcado como estimado).
// Mostra preview e so grava o que o usuario manter selecionado.
// `bare`: sem o Card/cabecalho proprios (para usar dentro de uma secao recolhivel).
// `compact`: so o botao "Preencher dados faltantes" (+ proposta inline ao clicar),
// sem moldura nem descricao - para ficar ao lado de "Abrir link informado".
export function EnrichMissingPanel({ productId, bare = false, compact = false }: { productId: string; bare?: boolean; compact?: boolean }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [proposals, setProposals] = useState<Proposal[] | null>(null);
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const range = useShiftClickRange<string>();

  function toggleChecked(key: string, value: boolean) {
    const ids = range.resolveRangeIds(key, (proposals ?? []).map((p) => p.key));
    setChecked((prev) => {
      const next = { ...prev };
      for (const id of ids) next[id] = value;
      return next;
    });
  }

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

  const trigger = !proposals && (
    <Button
      variant={compact ? "secondary" : "primary"}
      className={compact ? "h-9 px-3 text-sm" : ""}
      onClick={analyze}
      disabled={loading}
    >
      {loading ? <Loader2 size={15} className="animate-spin" /> : compact ? <Wand2 size={14} /> : <Sparkles size={15} />}
      {compact ? "Preencher dados faltantes" : "Analisar campos vazios"}
    </Button>
  );

  const proposalsBlock = proposals && proposals.length > 0 && (
    <div className="space-y-2">
      {proposals.map((p) => (
        <label key={p.key} className="flex items-center gap-3 rounded-control border px-3 py-2" style={{ borderColor: "var(--line)" }}>
          <input
            type="checkbox"
            checked={checked[p.key] ?? false}
            onClick={range.onCheckboxClick}
            onChange={(e) => toggleChecked(p.key, e.target.checked)}
            className="h-4 w-4"
          />
          <span className="flex-1 text-sm">
            <span className="font-medium" style={{ color: "var(--ink)" }}>{p.label}:</span> <span style={{ color: "var(--ink)" }}>{p.value}</span>
          </span>
          {p.source === "anuncio" ? (
            <span className="rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: "color-mix(in srgb, var(--ok) 14%, transparent)", color: "var(--ok)" }}>do anúncio</span>
          ) : (
            <span className="rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: "color-mix(in srgb, var(--warn) 14%, transparent)", color: "var(--warn)" }}>~ estimado (IA)</span>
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
  );

  const messages = (
    <>
      {message && <p className="mt-2 text-sm font-medium" style={{ color: "var(--ok)" }}>{message}</p>}
      {error && <p className="mt-2 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
    </>
  );

  // Compacto: so o botao + proposta inline (sem moldura/descricao). Sem largura
  // fixa para o botao caber ao lado de "Abrir link informado"; ao abrir a proposta,
  // o bloco cresce e quebra para a linha de baixo (flex-wrap do container).
  if (compact) {
    return (
      <div>
        {trigger}
        {proposalsBlock && <div className="mt-2 w-full">{proposalsBlock}</div>}
        {messages}
      </div>
    );
  }

  const content = (
    <>
      {!bare && (
        <div className="mb-1 flex items-center gap-2">
          <Wand2 size={18} style={{ color: "var(--muted)" }} />
          <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Preencher dados faltantes</h2>
        </div>
      )}
      <p className="mb-3 text-sm" style={{ color: "var(--muted)" }}>
        Completa campos vazios da planilha (peso, medidas, NCM, marca...) a partir da ficha do anuncio casado; o que faltar, a IA estima
        (marcado como <span className="font-medium">estimado</span>). Não sobrescreve o que já esta preenchido.
      </p>
      {trigger}
      {proposalsBlock}
      {messages}
    </>
  );

  return bare ? <div>{content}</div> : <Panel variant="flat" className="p-5">{content}</Panel>;
}
