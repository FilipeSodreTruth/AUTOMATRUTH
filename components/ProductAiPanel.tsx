"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, Loader2, Pencil, Wand2, X } from "lucide-react";
import { Panel } from "@/components/hud";
import { Button, Textarea } from "@/components/ui";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { useDialogA11y } from "@/components/useDialogA11y";
import { htmlToPlainText, plainTextToHtml } from "@/components/products/text-html";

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
  initialSpecWarning = null,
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
  // Aviso da trava de numero inventado (AiGeneration.specWarning): so sinaliza.
  initialSpecWarning?: string | null;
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
  const [specWarning, setSpecWarning] = useState<string | null>(initialSpecWarning);
  const [adjusting, setAdjusting] = useState(false);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  // Baseline do texto salvo: fechar com edicao nao salva pede confirmacao.
  const [baseline, setBaseline] = useState({ t: initialTitleSeo, d: htmlToPlainText(initialDescriptionHtml) });
  const [discardOpen, setDiscardOpen] = useState(false);
  const dirty = titleSeo !== baseline.t || descriptionText !== baseline.d;
  const lastServerCopy = useRef({ t: initialTitleSeo, d: initialDescriptionHtml, s: initialStatus });
  const newerSavedCopy = dirty && (baseline.t !== initialTitleSeo || baseline.d !== htmlToPlainText(initialDescriptionHtml));
  // Outro painel pode salvar uma descrição final. Sincroniza apenas quando
  // a versão recebida muda, preservando edições ainda não salvas.
  useEffect(() => {
    const previous = lastServerCopy.current;
    if (previous.t === initialTitleSeo && previous.d === initialDescriptionHtml && previous.s === initialStatus) return;
    if (dirty) return;
    lastServerCopy.current = { t: initialTitleSeo, d: initialDescriptionHtml, s: initialStatus };
    const text = htmlToPlainText(initialDescriptionHtml);
    setTitleSeo(initialTitleSeo);
    setDescriptionText(text);
    setStatus(initialStatus);
    setBaseline({ t: initialTitleSeo, d: text });
  }, [initialTitleSeo, initialDescriptionHtml, initialStatus, dirty]);
  const requestClose = useCallback(() => {
    if (dirty) setDiscardOpen(true);
    else setModalOpen(false);
  }, [dirty]);
  const modalRef = useDialogA11y(modalOpen && !discardOpen, requestClose);

  const hasText = Boolean(titleSeo.trim() || descriptionText.trim());

  async function generate() {
    setGenerating(true);
    setMessage({ type: "success", text: "Gerando título e descrição com IA..." });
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
      setSpecWarning(data.specWarning ?? null);
      setStatus("ai_generated");
      // O texto gerado já está salvo: fechar volta para esta versão.
      setBaseline({ t: data.titleSeo ?? "", d: htmlToPlainText(data.descriptionHtml ?? "") });
      setMessage({ type: "success", text: "Texto gerado. Revise abaixo." });
      setModalOpen(true);
      router.refresh();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao gerar texto." });
    } finally {
      setGenerating(false);
    }
  }

  async function applyAdjustment() {
    if (newerSavedCopy) return;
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
    const nextTitle = data.titleSeo ?? titleSeo;
    setSpecWarning(data.specWarning ?? null);
    const nextDescription = htmlToPlainText(data.descriptionHtml ?? plainTextToHtml(descriptionText));
    setTitleSeo(nextTitle);
    setDescriptionText(nextDescription);
    setStatus("ai_generated");
    // O ajuste também já está salvo no servidor.
    setBaseline({ t: nextTitle, d: nextDescription });
    setMessage({ type: "success", text: "Ajuste aplicado." });
    router.refresh();
  }

  async function approve() {
    if (newerSavedCopy) return;
    setMessage({ type: "success", text: "Aprovando texto..." });
    const response = await fetch(`/api/products/${productId}/ai-approval`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        status: "ai_approved",
        titleSeo,
        descriptionHtml: plainTextToHtml(descriptionText)
      })
    });
    if (!response.ok) {
      setMessage({ type: "error", text: "Falha ao aprovar texto." });
      return;
    }
    setStatus("ai_approved");
    setBaseline({ t: titleSeo, d: descriptionText });
    setMessage({ type: "success", text: "Texto aprovado." });
    setModalOpen(false);
    router.refresh();
  }

  return (
    <Panel variant="flat" className="p-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Descrição do produto</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            {status === "ai_approved"
              ? "Texto aprovado e pronto para exportar."
              : status === "ai_generated"
                ? "Texto gerado. Revise e aprove."
                : canGenerate
                  ? "Fonte pronta. Gere a descrição com IA."
                  : disabledReason}
          </p>
        </div>
        <Button onClick={generate} disabled={!canGenerate || generating} title={!canGenerate ? disabledReason : undefined}>
          {generating ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
          {generating ? "Gerando..." : "Gerar descrição"}
        </Button>
        {hasText && (
          <Button variant="secondary" onClick={() => setModalOpen(true)}>
            <Pencil size={15} /> Ver/editar texto
          </Button>
        )}
      </div>
      {message && !modalOpen && (
        <p className="mt-3 text-sm font-medium" style={{ color: message.type === "error" ? "var(--danger)" : "var(--ok)" }}>{message.text}</p>
      )}
      {specWarning && !modalOpen && (
        <p className="mt-2 text-sm font-medium" style={{ color: "var(--warn)" }}>⚠ Confira: {specWarning}</p>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "var(--overlay)" }} role="dialog" aria-modal="true" aria-label="Editar texto do produto">
          <div ref={modalRef} className="flex h-[90vh] w-full max-w-[1400px] flex-col overflow-hidden rounded-card shadow-xl" style={{ background: "var(--panel)" }}>
            <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: "var(--line)" }}>
              <h3 className="text-lg font-semibold" style={{ color: "var(--ink)" }}>Editar texto do produto</h3>
              <button
                className="focus-ring inline-flex h-9 w-9 items-center justify-center rounded-full border hover:bg-[color:var(--line)]"
                style={{ borderColor: "var(--line)", color: "var(--ink)" }}
                onClick={requestClose}
                aria-label="Fechar modal"
              >
                <X size={18} />
              </button>
            </div>
            {/* 3 colunas: planilha (esq) | descricao criada/editor (meio) | anuncio usado (dir). */}
            <div className="grid min-h-0 flex-1 gap-4 overflow-auto p-5 lg:grid-cols-[280px_minmax(0,1fr)_320px] lg:overflow-hidden">

              {/* ESQUERDA: dados da planilha */}
              <div className="rounded-card border p-4 lg:overflow-auto" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 20%, transparent)" }}>
                <p className="mb-3 text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>Dados da planilha</p>
                {sheetFields.length ? (
                  <dl className="space-y-1.5 text-sm">
                    {sheetFields.map((field) => (
                      <div key={field.label} className="grid grid-cols-[110px_1fr] gap-2">
                        <dt style={{ color: "var(--muted)" }}>{field.label}</dt>
                        <dd className="font-medium" style={{ color: "var(--ink)" }}>{field.value}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-sm" style={{ color: "var(--muted)" }}>Sem dados da planilha.</p>
                )}
                {sheetDescription && (
                  <div className="mt-3 border-t pt-3" style={{ borderColor: "var(--line)" }}>
                    <p className="mb-1 text-xs font-semibold" style={{ color: "var(--muted)" }}>Descrição enviada (cliente)</p>
                    <p className="whitespace-pre-line text-sm leading-6" style={{ color: "var(--ink)" }}>{sheetDescription}</p>
                  </div>
                )}
              </div>

              {/* MEIO: descricao criada (editor) */}
              <div className="flex min-h-0 flex-col lg:overflow-auto">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Título SEO</p>
                  <span className="text-xs font-semibold tabular-nums" style={{ color: titleCountColor(titleSeo.length) }}>
                    {titleSeo.length}/60 caracteres{titleSeo.length > 60 ? " · acima do limite do Mercado Livre" : titleSeo.length >= 50 && titleSeo.length <= 60 ? " · ideal" : ""}
                  </span>
                </div>
                <Textarea value={titleSeo} onChange={(event) => setTitleSeo(event.target.value)} className="mb-4 min-h-[64px] w-full text-base" />
                <p className="mb-2 text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Descrição em texto normal</p>
                <Textarea id="product-description-preview-text" value={descriptionText} onChange={(event) => setDescriptionText(event.target.value)} className="min-h-[160px] w-full flex-1 text-sm" />
                {newerSavedCopy && <p role="alert" className="mt-2 text-sm" style={{ color: "var(--warn)" }}>Uma nova versão foi salva enquanto você editava. Seu rascunho foi mantido. Feche e descarte as alterações para carregar a versão atual antes de aprovar.</p>}
                <p className="mb-2 mt-4 text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Instrução para ajuste com IA</p>
                <Textarea
                  value={instruction}
                  onChange={(event) => setInstruction(event.target.value)}
                  placeholder="Ex.: encurtar título, deixar mais comercial, remover informação sem confirmação..."
                  className="min-h-[64px] w-full text-sm"
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span className="text-xs font-semibold" style={{ color: "var(--muted)" }}>Aplicar ajuste em:</span>
                  {([
                    ["all", "Título e descrição"],
                    ["title", "Só título"],
                    ["description", "Só descrição"]
                  ] as const).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setAdjustScope(value)}
                      className="rounded-full border px-3 py-1 text-xs font-medium transition"
                      style={
                        adjustScope === value
                          ? { background: "var(--neon)", borderColor: "var(--neon)", color: "var(--accent-ink)" }
                          : { borderColor: "var(--line)", color: "var(--muted)" }
                      }
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={applyAdjustment} disabled={adjusting || newerSavedCopy}>
                    {adjusting ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
                    {adjusting ? "Ajustando..." : "Aplicar ajuste"}
                  </Button>
                  {hasText && (
                    <Button onClick={approve} disabled={newerSavedCopy} data-hotkey="aprovar" title="Salva o texto atual e aprova (atalho: tecla A)" style={{ background: "var(--ok)", boxShadow: "none" }}>
                      <Check size={16} /> Aprovar texto
                    </Button>
                  )}
                  <Button variant="danger" onClick={requestClose}>Fechar</Button>
                </div>
                {message && (
                  <p className="mt-3 text-sm font-medium" style={{ color: message.type === "error" ? "var(--danger)" : "var(--ok)" }}>{message.text}</p>
                )}
                {specWarning && (
                  <p className="mt-2 text-sm font-medium" style={{ color: "var(--warn)" }}>⚠ Confira: {specWarning}</p>
                )}
              </div>

              {/* DIREITA: dados do anuncio fornecidos como fonte para a IA */}
              <div className="rounded-card border p-4 lg:overflow-auto" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 20%, transparent)" }}>
                <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>Dados do anúncio (fonte da IA)</p>
                <p className="mb-3 mt-1 text-[11px] leading-snug" style={{ color: "var(--muted)" }}>
                  A IA recebe estes dados e usa só o que for relevante - sem inventar nem copiar conflito (ex.: cor diferente da planilha).
                </p>
                {announcementTitle && <p className="mb-2 text-sm font-medium" style={{ color: "var(--ink)" }}>{announcementTitle}</p>}
                {announcementAttributes.length > 0 ? (
                  <>
                    <p className="mb-1 text-xs font-semibold" style={{ color: "var(--muted)" }}>
                      Ficha técnica{technicalMode === "parcial" ? " (parcial - contexto)" : ""}
                    </p>
                    <dl className="space-y-1.5 text-sm">
                      {announcementAttributes.map((attr) => (
                        <div key={attr.name} className="grid grid-cols-[110px_1fr] gap-2">
                          <dt style={{ color: "var(--muted)" }}>{attr.name}</dt>
                          <dd className="font-medium" style={{ color: "var(--ink)" }}>{attr.value}</dd>
                        </div>
                      ))}
                    </dl>
                  </>
                ) : (
                  <p className="text-xs" style={{ color: "var(--muted)" }}>Ficha técnica do anúncio não foi autorizada para a IA (decisão: não usar técnica do ML).</p>
                )}
                {announcementDescription && (
                  <div className="mt-3 border-t pt-3" style={{ borderColor: "var(--line)" }}>
                    <p className="mb-1 text-xs font-semibold" style={{ color: "var(--muted)" }}>Descrição do anúncio</p>
                    <p className="whitespace-pre-line text-sm leading-6" style={{ color: "var(--ink)" }}>{announcementDescription}</p>
                  </div>
                )}
                {!announcementTitle && !announcementAttributes.length && !announcementDescription && (
                  <p className="text-sm" style={{ color: "var(--muted)" }}>Sem anúncio vinculado.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog
        open={discardOpen}
        title="Descartar alterações não salvas?"
        description="O título e a descrição voltam ao último texto salvo."
        confirmLabel="Descartar alterações"
        cancelLabel="Continuar editando"
        onConfirm={() => {
          setTitleSeo(baseline.t);
          setDescriptionText(baseline.d);
          setInstruction("");
          setDiscardOpen(false);
          setModalOpen(false);
        }}
        onCancel={() => setDiscardOpen(false)}
      />
    </Panel>
  );
}

// Cor do contador de titulo: verde no ideal (50-60), ambar abaixo, vermelho
// acima do limite de 60 caracteres do Mercado Livre.
function titleCountColor(length: number) {
  if (length > 60) return "var(--danger)";
  if (length >= 50) return "var(--ok)";
  return "var(--muted)";
}
