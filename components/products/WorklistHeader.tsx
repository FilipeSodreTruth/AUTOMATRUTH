"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, ChevronRight, FileSpreadsheet, Image as ImageIcon, MoreHorizontal, Wand2 } from "lucide-react";
import { Button, LinkButton } from "@/components/ui";
import type { WorkflowStageResult } from "@/lib/workflow-stage";

// Cabecalho da worklist: barra de progresso + frase da etapa atual, botao
// primario (gerar textos em lote OU continuar o fluxo) e menu "..." com atalhos.
export function WorklistHeader({
  stage,
  isAdmin,
  readyForAi,
  photosToReview
}: {
  stage: WorkflowStageResult;
  isAdmin: boolean;
  readyForAi: number;
  photosToReview: number;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);

  // Fecha o menu "..." com Esc.
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  // Geracao de titulos/descricoes em lote — copiado de WorkflowActions.tsx:18-30.
  async function generateAll() {
    setLoading(true);
    setMessage("Gerando títulos e descrições em lote...");
    try {
      const response = await fetch("/api/products/generate-all", { method: "POST" });
      if (!response.ok) {
        setMessage(`A geração em lote falhou (erro ${response.status}). Nada foi perdido — tente de novo.`);
        setLoading(false);
        return;
      }
      const data = await response.json();
      const generated = data.generated || 0;
      const skipped = data.skipped || 0;
      setMessage(`Gerados: ${generated}. Ignorados: ${skipped}. Falhas: ${data.failed || 0}. Atualizando painel...`);
      setLoading(false);
      router.refresh();
    } catch {
      setMessage("Sem conexão com o servidor. Nada foi perdido — tente de novo.");
      setLoading(false);
    }
  }

  // Posicao ao longo do fluxo (importar -> ... -> exportar): 0% a 100%.
  const currentIndex = stage.steps.findIndex((s) => s.id === stage.current);
  const pct = stage.steps.length > 1 ? (currentIndex / (stage.steps.length - 1)) * 100 : 0;

  const primaryIsGenerate = stage.current === "textos" && readyForAi > 0;

  return (
    <div className="mb-6 rounded-card border p-5 shadow-soft" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
      <div className="flex flex-wrap items-center gap-2">
        {stage.steps.map((s, i) => (
          <span key={s.id} className="flex items-center gap-2">
            {i > 0 && <ChevronRight size={12} style={{ color: "var(--muted)" }} aria-hidden />}
            <span
              className="inline-flex items-center gap-1 text-xs font-semibold"
              style={{ color: s.state === "current" ? "var(--green-text)" : s.state === "done" ? "var(--ok)" : "var(--muted)" }}
            >
              {s.state === "done" && <Check size={12} aria-hidden />}{s.label}
            </span>
          </span>
        ))}
      </div>
      <div className="mt-3 h-2 w-full overflow-hidden rounded-full" style={{ background: "var(--line)" }}>
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: "var(--neon)" }} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <p className="mr-auto text-sm font-medium" style={{ color: "var(--ink)" }}>{stage.phrase}</p>
        {primaryIsGenerate ? (
          <Button onClick={generateAll} disabled={loading}>
            <Wand2 size={16} /> {loading ? "Gerando..." : `Gerar textos (${readyForAi})`}
          </Button>
        ) : (
          <LinkButton href={stage.continueHref}>{stage.continueLabel}</LinkButton>
        )}
        <div className="relative">
          <button
            type="button"
            aria-label="Mais ações"
            onClick={() => setMenuOpen((v) => !v)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border hover:bg-[color:var(--line)]"
            style={{ borderColor: "var(--line)", color: "var(--ink)" }}
          >
            <MoreHorizontal size={18} />
          </button>
          {menuOpen && (
            <>
              <button className="fixed inset-0 z-20 cursor-default" aria-hidden onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 top-full z-30 mt-1 w-56 rounded-control border p-1 shadow-xl" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
                {photosToReview > 0 ? (
                  <Link
                    href="/products?img=review"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2 rounded-card px-3 py-2 text-sm hover:bg-[color:var(--line)]"
                    style={{ color: "var(--ink)" }}
                  >
                    <ImageIcon size={15} /> Revisar fotos ({photosToReview})
                  </Link>
                ) : (
                  <span className="flex items-center gap-2 rounded-card px-3 py-2 text-sm opacity-40" style={{ color: "var(--ink)" }}>
                    <ImageIcon size={15} /> Revisar fotos (0)
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => { setMenuOpen(false); void generateAll(); }}
                  disabled={loading || readyForAi === 0}
                  className="flex w-full items-center gap-2 rounded-full px-3 py-2 text-left text-sm hover:bg-[color:var(--line)] disabled:cursor-not-allowed disabled:opacity-50"
                  style={{ color: "var(--ink)" }}
                >
                  <Wand2 size={15} /> Gerar textos ({readyForAi})
                </button>
                {isAdmin && (
                  <Link
                    href="/products?view=sheet"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2 rounded-card px-3 py-2 text-sm hover:bg-[color:var(--line)]"
                    style={{ color: "var(--ink)" }}
                  >
                    <FileSpreadsheet size={15} /> Editar em planilha
                  </Link>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      {message && <p role="status" aria-live="polite" className="mt-3 text-sm font-medium" style={{ color: "var(--ink)" }}>{message}</p>}
    </div>
  );
}
