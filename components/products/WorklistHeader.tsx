"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { FileSpreadsheet, Image as ImageIcon, MoreHorizontal, Wand2 } from "lucide-react";
import { Button, LinkButton } from "@/components/ui";
import { StageTrack } from "@/components/dashboard/StageTrack";
import type { WorkflowStageResult } from "@/lib/workflow-stage";

// Cabecalho da worklist: barra de progresso + frase da etapa atual, botao
// primario (gerar textos em lote OU continuar o fluxo) e menu "..." com atalhos.
export function WorklistHeader({
  stage,
  canEditSheet,
  readyForAi,
  photosToReview
}: {
  stage: WorkflowStageResult;
  canEditSheet: boolean;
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
  // O rate limit da OpenAI da ~2,5 produtos/min: avisa a duracao esperada em vez
  // de deixar o operador olhando uma mensagem estatica achando que travou.
  async function generateAll() {
    setLoading(true);
    const minutos = Math.max(1, Math.ceil(readyForAi / 2.5));
    setMessage(
      `Gerando títulos e descrições de ${readyForAi} ${readyForAi === 1 ? "produto" : "produtos"}... ` +
        `isso leva cerca de ${minutos} ${minutos === 1 ? "minuto" : "minutos"}. Você pode continuar navegando.`
    );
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
      {/* Mesma trilha de etapas do dashboard: uma gramatica so para o fluxo. */}
      <StageTrack steps={stage.steps} />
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
          <LinkButton href={stage.continueHref} prefetch={false}>{stage.continueLabel}</LinkButton>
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
                    prefetch={false}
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
                {canEditSheet && (
                  <Link
                    href="/products?view=sheet"
                    prefetch={false}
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
