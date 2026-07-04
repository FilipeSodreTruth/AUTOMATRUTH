"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Image as ImageIcon, Play, Wand2 } from "lucide-react";
import { Kicker } from "@/components/hud";
import { Button, Card } from "@/components/ui";

export function WorkflowActions({ firstPendingId, readyForAi, generatedCount, projectName, photosToReview = 0 }: { firstPendingId?: string | null; readyForAi: number; generatedCount: number; projectName: string; photosToReview?: number }) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [message, setMessage] = useState("");
  const [localReadyForAi, setLocalReadyForAi] = useState(readyForAi);
  const [localGeneratedCount, setLocalGeneratedCount] = useState(generatedCount);

  async function generateAll() {
    setLoading(true);
    setMessage("Gerando titulos e descricoes em lote...");
    const response = await fetch("/api/products/generate-all", { method: "POST" });
    const data = await response.json();
    const generated = data.generated || 0;
    const skipped = data.skipped || 0;
    setLocalReadyForAi(Math.max(localReadyForAi - generated - skipped, 0));
    setLocalGeneratedCount((current) => current + generated);
    setMessage(`Gerados: ${generated}. Ignorados: ${skipped}. Falhas: ${data.failed || 0}. Atualizando painel...`);
    setLoading(false);
    router.refresh();
  }

  async function resetAllProducts() {
    const typed = window.prompt(
      `Remover TODOS os produtos do projeto "${projectName}" (candidatos, textos e imagens junto)? So afeta este projeto e NAO tem como desfazer.\n\nDigite o nome do projeto para confirmar:`
    );
    if (typed === null) return;
    if (typed.trim() !== projectName.trim()) {
      setMessage("O nome digitado nao confere - reset cancelado.");
      return;
    }
    setResetting(true);
    setMessage("Limpando produtos e logs da fila...");
    const response = await fetch("/api/curation/products/reset", { method: "POST" });
    const data = await response.json();
    setMessage(`Reset concluido. Produtos removidos: ${data.products ?? 0}. Logs removidos: ${data.webhookLogs ?? 0}.`);
    setResetting(false);
    window.location.reload();
  }

  return (
    <Card className="mb-6 p-5">
      <div className="flex flex-col gap-4 xl:flex-row xl:items-center">
        <div className="mr-auto">
          <Kicker>FLUXO</Kicker>
          <h2 className="mt-1 text-base font-semibold" style={{ color: "var(--ink)" }}>Fluxo de trabalho</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Revise todos os produtos primeiro, depois gere textos em lote e baixe a planilha Bling.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {firstPendingId ? (
            <Link
              className="inline-flex h-10 items-center gap-2 rounded-[10px] px-4 text-sm font-medium text-black hover:brightness-110"
              style={{ background: "var(--neon)" }}
              href={`/products/${firstPendingId}`}
            >
              <Play size={16} /> Continuar revisao
            </Link>
          ) : (
            <span
              className="inline-flex h-10 items-center rounded-[10px] px-4 text-sm font-medium"
              style={{ background: "color-mix(in srgb, var(--ok) 14%, transparent)", color: "var(--ok)" }}
            >
              Revisao finalizada
            </span>
          )}
          <Link
            className={`inline-flex h-10 items-center gap-2 rounded-[10px] border px-4 text-sm font-medium ${photosToReview > 0 ? "hover:bg-[color:var(--line)]" : "pointer-events-none opacity-40"}`}
            style={{ borderColor: "var(--line)", color: "var(--ink)" }}
            href="/dashboard?img=review#grid-produtos"
            title="Mostrar so os produtos com fotos aguardando revisao"
            aria-disabled={photosToReview === 0}
          >
            <ImageIcon size={16} /> Revisar fotos ({photosToReview})
          </Link>
          <Button variant="secondary" onClick={generateAll} disabled={loading || localReadyForAi === 0}>
            <Wand2 size={16} /> {loading ? "Gerando..." : `Gerar descricoes (${localReadyForAi})`}
          </Button>
          <Button variant="danger" onClick={resetAllProducts} disabled={resetting || loading}>
            {resetting ? "Limpando..." : "Resetar produtos"}
          </Button>
        </div>
      </div>
      {message && <p className="mt-3 text-sm font-medium" style={{ color: "var(--ink)" }}>{message}</p>}
    </Card>
  );
}
