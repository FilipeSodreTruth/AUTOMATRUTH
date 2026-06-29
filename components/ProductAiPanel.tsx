"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Pencil, Wand2, X } from "lucide-react";
import { Button, Card, Textarea } from "@/components/ui";

// Painel de geracao e edicao de texto dentro da pagina do produto.
// "Gerar descricao" usa o mesmo prompt do lote, so para este produto, e marca
// como Texto gerado. "Ver/editar texto" abre o mesmo modal do dashboard.
export type SheetField = { label: string; value: string };
export type AnnouncementAttr = { name: string; value: string };

export function ProductAiPanel({
  productId,
  canGenerate,
  disabledReason,
  initialTitleSeo,
  initialDescriptionHtml,
  initialStatus,
  sheetFields = [],
  sheetDescription = "",
  announcementTitle = "",
  announcementAttributes = [],
  announcementDescription = "",
  technicalMode = ""
}: {
  productId: string;
  canGenerate: boolean;
  disabledReason: string;
  initialTitleSeo: string;
  initialDescriptionHtml: string;
  initialStatus: string;
  sheetFields?: SheetField[];
  sheetDescription?: string;
  announcementTitle?: string;
  announcementAttributes?: AnnouncementAttr[];
  announcementDescription?: string;
  technicalMode?: string;
}) {
  const router = useRouter();
  const [generating, setGenerating] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [titleSeo, setTitleSeo] = useState(initialTitleSeo);
  const [descriptionText, setDescriptionText] = useState(htmlToPlainText(initialDescriptionHtml));
  const [instruction, setInstruction] = useState("");
  const [adjustScope, setAdjustScope] = useState<"all" | "title" | "description">("all");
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
        currentDescriptionHtml: plainTextToHtml(descriptionText),
        scope: adjustScope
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
          <p className="mt-1 text-sm text-slate-600">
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
          <div className="flex h-[90vh] w-full max-w-[1400px] flex-col overflow-hidden rounded-lg bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <h3 className="text-lg font-semibold">Editar texto do produto</h3>
              <button className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 hover:bg-slate-50" onClick={() => setModalOpen(false)} aria-label="Fechar modal">
                <X size={18} />
              </button>
            </div>
            {/* 3 colunas: planilha (esq) | descricao criada/editor (meio) | anuncio usado (dir). */}
            <div className="grid min-h-0 flex-1 gap-4 overflow-auto p-5 lg:grid-cols-[280px_minmax(0,1fr)_320px] lg:overflow-hidden">

              {/* ESQUERDA: dados da planilha */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 lg:overflow-auto">
                <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-slate-500">Dados da planilha</p>
                {sheetFields.length ? (
                  <dl className="space-y-1.5 text-sm">
                    {sheetFields.map((field) => (
                      <div key={field.label} className="grid grid-cols-[110px_1fr] gap-2">
                        <dt className="text-slate-500">{field.label}</dt>
                        <dd className="font-medium text-slate-900">{field.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-sm text-slate-400">Sem dados da planilha.</p>
                )}
                {sheetDescription && (
                  <div className="mt-3 border-t border-slate-200 pt-3">
                    <p className="mb-1 text-xs font-semibold text-slate-500">Descricao enviada (cliente)</p>
                    <p className="whitespace-pre-line text-sm leading-6 text-slate-700">{sheetDescription}</p>
                  </div>
                )}
              </div>

              {/* MEIO: descricao criada (editor) */}
              <div className="flex min-h-0 flex-col lg:overflow-auto">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase text-slate-500">Titulo SEO</p>
                  <span className={titleCountClass(titleSeo.length)}>
                    {titleSeo.length}/60 caracteres{titleSeo.length > 60 ? " · acima do limite do Mercado Livre" : titleSeo.length >= 50 && titleSeo.length <= 60 ? " · ideal" : ""}
                  </span>
                </div>
                <Textarea value={titleSeo} onChange={(event) => setTitleSeo(event.target.value)} className="mb-4 min-h-[80px] w-full text-base" />
                <p className="mb-2 text-xs font-semibold uppercase text-slate-500">Descricao em texto normal</p>
                <Textarea value={descriptionText} onChange={(event) => setDescriptionText(event.target.value)} className="min-h-[320px] w-full flex-1 text-sm" />
                <p className="mb-2 mt-4 text-xs font-semibold uppercase text-slate-500">Instrucao para ajuste com IA</p>
                <Textarea
                  value={instruction}
                  onChange={(event) => setInstruction(event.target.value)}
                  placeholder="Ex.: encurtar titulo, deixar mais comercial, remover informacao sem confirmacao..."
                  className="min-h-[80px] w-full text-sm"
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold text-slate-500">Aplicar ajuste em:</span>
                  {([
                    ["all", "Título e descrição"],
                    ["title", "Só título"],
                    ["description", "Só descrição"]
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setAdjustScope(value)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition ${
                        adjustScope === value ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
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

              {/* DIREITA: dados do anuncio fornecidos como fonte para a IA */}
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 lg:overflow-auto">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Dados do anuncio (fonte da IA)</p>
                <p className="mb-3 mt-1 text-[11px] leading-snug text-slate-400">
                  A IA recebe estes dados e usa so o que for relevante - sem inventar nem copiar conflito (ex.: cor diferente da planilha).
                </p>
                {announcementTitle && <p className="mb-2 text-sm font-medium text-slate-900">{announcementTitle}</p>}
                {announcementAttributes.length > 0 ? (
                  <>
                    <p className="mb-1 text-xs font-semibold text-slate-500">
                      Ficha tecnica{technicalMode === "parcial" ? " (parcial - contexto)" : ""}
                    </p>
                    <dl className="space-y-1.5 text-sm">
                      {announcementAttributes.map((attr) => (
                        <div key={attr.name} className="grid grid-cols-[110px_1fr] gap-2">
                          <dt className="text-slate-500">{attr.name}</dt>
                          <dd className="font-medium text-slate-900">{attr.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </>
                ) : (
                  <p className="text-xs text-slate-400">Ficha tecnica do anuncio nao foi autorizada para a IA (decisao: nao usar tecnica do ML).</p>
                )}
                {announcementDescription && (
                  <div className="mt-3 border-t border-slate-200 pt-3">
                    <p className="mb-1 text-xs font-semibold text-slate-500">Descricao do anuncio</p>
                    <p className="whitespace-pre-line text-sm leading-6 text-slate-700">{announcementDescription}</p>
                  </div>
                )}
                {!announcementTitle && !announcementAttributes.length && !announcementDescription && (
                  <p className="text-sm text-slate-400">Sem anuncio vinculado.</p>
                )}
              </div>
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
  return base + "text-slate-400";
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
