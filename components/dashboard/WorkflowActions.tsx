"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download, Image as ImageIcon, Play, Wand2 } from "lucide-react";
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
          <h2 className="text-base font-semibold">Fluxo de trabalho</h2>
          <p className="mt-1 text-sm text-slate-600">Revise todos os produtos primeiro, depois gere textos em lote e baixe a planilha Bling.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {firstPendingId ? (
            <Link className="inline-flex h-10 items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800" href={`/products/${firstPendingId}`}>
              <Play size={16} /> Continuar revisao
            </Link>
          ) : (
            <span className="inline-flex h-10 items-center rounded-md bg-emerald-50 px-4 text-sm font-medium text-emerald-800">Revisao finalizada</span>
          )}
          <Link
            className={`inline-flex h-10 items-center gap-2 rounded-md border border-slate-200 px-4 text-sm font-medium ${photosToReview > 0 ? "bg-white hover:bg-slate-50" : "pointer-events-none opacity-40"}`}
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
          <a className="inline-flex h-10 items-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-medium text-white hover:bg-slate-800" href="/api/export/bling">
            <Download size={16} /> Baixar Bling ({localGeneratedCount})
          </a>
        </div>
      </div>
      {message && <p className="mt-3 text-sm font-medium text-slate-700">{message}</p>}
    </Card>
  );
}
