"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Pencil, Wand2, X } from "lucide-react";
import { Button, Card, Textarea } from "@/components/ui";

// Painel de geracao e edicao de texto dentro da pagina do produto.
// "Gerar descricao" usa o mesmo prompt do lote, so para este produto, e marca
// como Texto gerado. "Ver/editar texto" abre o mesmo modal do dashboard.
export function ProductAiPanel({
  productId,
  canGenerate,
  disabledReason,
  initialTitleSeo,
  initialDescriptionHtml,
  initialStatus
}: {
  productId: string;
  canGenerate: boolean;
  disabledReason: string;
  initialTitleSeo: string;
  initialDescriptionHtml: string;
  initialStatus: string;
}) {
  const router = useRouter();
  const [generating, setGenerating] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [titleSeo, setTitleSeo] = useState(initialTitleSeo);
  const [descriptionText, setDescriptionText] = useState(htmlToPlainText(initialDescriptionHtml));
  const [instruction, setInstruction] = useState("");
  const [status, setStatus] = useState(initialStatus);
  const [saving, setSaving] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const hasText = Boolean(titleSeo.trim() || descriptionText.trim());

  async function generate() {
    setGenerating(true);
    setMessage({ type: "success", text: "Gerando titulo e descricao com IA..." });
    try {
      const response = await fetch(`/api/products/${productId}/generate-ai`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({})
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao gerar texto.");
      setTitleSeo(data.titleSeo ?? "");
      setDescriptionText(htmlToPlainText(data.descriptionHtml ?? ""));
      setStatus("ai_generated");
      setMessage({ type: "success", text: "Texto gerado. Revise abaixo." });
      setModalOpen(true);
      router.refresh();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao gerar texto." });
    } finally {
      setGenerating(false);
    }
  }

  async function saveManual() {
    setSaving(true);
    setMessage({ type: "success", text: "Salvando texto..." });
    const response = await fetch(`/api/products/${productId}/ai-manual`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ titleSeo, descriptionHtml: plainTextToHtml(descriptionText) })
    });
    setSaving(false);
    if (!response.ok) {
      setMessage({ type: "error", text: "Falha ao salvar texto." });
      return;
    }
    setStatus("ai_generated");
    setMessage({ type: "success", text: "Texto salvo." });
    router.refresh();
  }

  async function applyAdjustment() {
    setAdjusting(true);
    setMessage({ type: "success", text: "Aplicando ajuste com IA..." });
    const response = await fetch(`/api/products/${productId}/generate-ai`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operatorInstruction: instruction || "Ajustar o texto atual mantendo os dados confirmados.",
        currentTitleSeo: titleSeo,
        currentDescriptionHtml: plainTextToHtml(descriptionText)
      })
    });
    const data = await response.json().catch(() => ({}));
    setAdjusting(false);
    if (!response.ok || !data.ok) {
      setMessage({ type: "error", text: data.error || "Falha ao aplicar ajuste com IA." });
      return;
    }
    setTitleSeo(data.titleSeo ?? titleSeo);
    setDescriptionText(htmlToPlainText(data.descriptionHtml ?? plainTextToHtml(descriptionText)));
    setStatus("ai_generated");
    setMessage({ type: "success", text: "Ajuste aplicado." });
    router.refresh();
  }

  async function approve() {
    setMessage({ type: "success", text: "Aprovando texto..." });
    const response = await fetch(`/api/products/${productId}/ai-approval`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "ai_approved" })
    });
    if (!response.ok) {
      setMessage({ type: "error", text: "Falha ao aprovar texto." });
      return;
    }
    setStatus("ai_approved");
    setMessage({ type: "success", text: "Texto aprovado." });
    setModalOpen(false);
    router.refresh();
  }

  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h2 className="text-base font-semibold">Descricao do produto</h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">
            {status === "ai_approved"
              ? "Texto aprovado e pronto para exportar."
              : status === "ai_generated"
                ? "Texto gerado. Revise e aprove."
                : canGenerate
                  ? "Fonte pronta. Gere a descricao com IA."
                  : disabledReason}
          </p>
        </div>
        <Button onClick={generate} disabled={!canGenerate || generating} title={!canGenerate ? disabledReason : undefined}>
          {generating ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
          {generating ? "Gerando..." : "Gerar descricao"}
        </Button>
        {hasText && (
          <Button variant="secondary" onClick={() => setModalOpen(true)}>
            <Pencil size={15} /> Ver/editar texto
          </Button>
        )}
      </div>
      {message && !modalOpen && (
        <p className={message.type === "error" ? "mt-3 text-sm font-medium text-red-700" : "mt-3 text-sm font-medium text-emerald-700"}>{message.text}</p>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <div className="max-h-[92vh] w-full max-w-4xl overflow-auto rounded-lg bg-white dark:bg-slate-900 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-700 px-5 py-4">
              <h3 className="text-lg font-semibold">Editar texto do produto</h3>
              <button className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800" onClick={() => setModalOpen(false)} aria-label="Fechar modal">
                <X size={18} />
              </button>
            </div>
            <div className="p-5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">Titulo SEO</p>
                <span className={titleCountClass(titleSeo.length)}>
                  {titleSeo.length}/60 caracteres{titleSeo.length > 60 ? " · acima do limite do Mercado Livre" : titleSeo.length >= 50 && titleSeo.length <= 60 ? " · ideal" : ""}
                </span>
              </div>
              <Textarea value={titleSeo} onChange={(event) => setTitleSeo(event.target.value)} className="mb-4 min-h-[90px] w-full text-base" />
              <p className="mb-2 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">Descricao em texto normal</p>
              <Textarea value={descriptionText} onChange={(event) => setDescriptionText(event.target.value)} className="min-h-[360px] w-full text-sm" />
              <p className="mb-2 mt-4 text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">Instrucao para ajuste com IA</p>
              <Textarea
                value={instruction}
                onChange={(event) => setInstruction(event.target.value)}
                placeholder="Ex.: encurtar titulo, deixar mais comercial, remover informacao sem confirmacao..."
                className="min-h-[96px] w-full text-sm"
              />
              <div className="mt-4 flex flex-wrap gap-2">
                <Button onClick={saveManual} disabled={saving}>
                  {saving ? "Salvando..." : "Atualizar e salvar"}
                </Button>
                <Button onClick={applyAdjustment} disabled={adjusting}>
                  {adjusting ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
                  {adjusting ? "Ajustando..." : "Aplicar ajuste"}
                </Button>
                {hasText && (
                  <Button variant="secondary" onClick={approve}>
                    <Check size={16} /> Aprovar texto
                  </Button>
                )}
                <Button variant="secondary" onClick={() => setModalOpen(false)}>Fechar</Button>
              </div>
              {message && (
                <p className={message.type === "error" ? "mt-3 text-sm font-medium text-red-700" : "mt-3 text-sm font-medium text-emerald-700"}>{message.text}</p>
              )}
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

// Cor do contador de titulo: verde no ideal (50-60), ambar abaixo, vermelho
// acima do limite de 60 caracteres do Mercado Livre.
function titleCountClass(length: number) {
  const base = "text-xs font-semibold tabular-nums ";
  if (length > 60) return base + "text-red-600";
  if (length >= 50) return base + "text-emerald-600";
  return base + "text-slate-400 dark:text-slate-500";
}

function htmlToPlainText(value: string) {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<p[^>]*>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function plainTextToHtml(value: string) {
  const escaped = String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<p>${escaped.replace(/\n/g, "<br>")}</p>`;
}
