"use client";

import { useState } from "react";
import { Check, Copy, Loader2, Save, Send, Wand2 } from "lucide-react";
import { AiGeneration } from "@prisma/client";
import { Button, Card, Input, Textarea } from "@/components/ui";

export function AiPreviewPanel({ productId, ai }: { productId: string; ai?: AiGeneration | null }) {
  const [tab, setTab] = useState<"preview" | "code">("preview");
  const [instruction, setInstruction] = useState("");
  const [loadingAction, setLoadingAction] = useState<"generate" | "approve" | "manual" | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [manualTitle, setManualTitle] = useState(ai?.titleSeo ?? "");
  const [manualText, setManualText] = useState(htmlToPlainText(ai?.descriptionHtml ?? ""));
  const title = manualTitle;
  const html = plainTextToHtml(manualText);
  const hasGeneratedText = Boolean(title || manualText);
  const charCount = manualTitle.length;
  const titleWarning = charCount > 0 && (charCount < 55 || charCount > 60);

  async function generate() {
    setLoadingAction("generate");
    setMessage(hasGeneratedText ? "Aplicando ajuste na IA..." : "Gerando texto com IA...");
    setError("");
    const response = await fetch(`/api/products/${productId}/generate-ai`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operatorInstruction: instruction,
        currentTitleSeo: manualTitle,
        currentDescriptionHtml: plainTextToHtml(manualText)
      })
    });
    if (!response.ok) {
      const data = await response.json().catch(() => ({}));
      setLoadingAction(null);
      setMessage("");
      setError(data.error || "Nao foi possivel gerar o texto.");
      return;
    }
    setMessage("Texto gerado. Atualizando previa...");
    window.location.reload();
  }

  async function approve() {
    setLoadingAction("approve");
    setMessage("Aprovando texto...");
    setError("");
    const response = await fetch(`/api/products/${productId}/ai-approval`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status: "ai_approved" })
    });
    if (!response.ok) {
      setLoadingAction(null);
      setMessage("");
      setError("Nao foi possivel aprovar o texto.");
      return;
    }
    setMessage("Texto aprovado. Atualizando...");
    window.location.reload();
  }

  async function saveManual() {
    setLoadingAction("manual");
    setMessage("Salvando edicao manual...");
    setError("");
    const response = await fetch(`/api/products/${productId}/ai-manual`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ titleSeo: manualTitle, descriptionHtml: plainTextToHtml(manualText) })
    });
    if (!response.ok) {
      setLoadingAction(null);
      setMessage("");
      setError("Nao foi possivel salvar a edicao manual.");
      return;
    }
    setLoadingAction(null);
    setMessage("Edicao manual salva.");
  }

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="mr-auto">
          <h2 className="text-base font-semibold">Texto da IA</h2>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Revise o título e a descrição antes de aprovar para exportação.</p>
        </div>
        <Button variant="secondary" onClick={() => navigator.clipboard.writeText(title)} disabled={!title}><Copy size={16} /> Copiar título</Button>
        <Button variant="secondary" onClick={() => navigator.clipboard.writeText(html)} disabled={!html}><Copy size={16} /> Copiar HTML</Button>
      </div>
      <div className="rounded-card border border-[color:var(--line)] bg-[color:var(--panel-inset)] p-4">
        <label className="text-xs font-semibold uppercase text-[color:var(--muted)]" htmlFor="manual-ai-title">Título SEO</label>
        <Input
          id="manual-ai-title"
          className="mt-2 h-11 bg-[color:var(--panel)] text-base font-semibold"
          value={manualTitle}
          onChange={(event) => setManualTitle(event.target.value)}
          placeholder="Aguardando geracao"
        />
        <p className={titleWarning ? "mt-2 text-sm font-medium text-[color:var(--warn)]" : "mt-2 text-sm text-[color:var(--muted)]"}>{charCount} caracteres {titleWarning ? "· fora da faixa recomendada de 55 a 60" : ""}</p>
      </div>
      <div className="mt-4 flex gap-2">
        <Button variant={tab === "preview" ? "primary" : "secondary"} onClick={() => setTab("preview")}>Previa</Button>
        <Button variant={tab === "code" ? "primary" : "secondary"} onClick={() => setTab("code")}>HTML</Button>
      </div>
      <div className="mt-3 rounded-card border border-[color:var(--line)] bg-[color:var(--panel)] p-4">
        {tab === "preview" ? (
          <Textarea
            className="min-h-[360px] w-full resize-y border-0 p-0 text-sm leading-6 shadow-none focus:ring-0"
            value={manualText}
            onChange={(event) => setManualText(event.target.value)}
            placeholder="Sem descrição gerada."
          />
        ) : (
          <pre className="whitespace-pre-wrap text-xs text-[color:var(--muted)]">{html || "Sem HTML gerado."}</pre>
        )}
      </div>
      <div className="mt-4 grid gap-3">
        <div>
          <label className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }} htmlFor="ai-adjustment-instruction">
            Instrucao para a IA
          </label>
          <Textarea
            id="ai-adjustment-instruction"
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
            placeholder={hasGeneratedText ? "Ex.: encurtar titulo, deixar descricao mais comercial, remover safra se nao estiver confirmada..." : "Opcional. Ex.: destacar volume, tipo do vinho ou manter linguagem mais tecnica."}
          />
          <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
            {hasGeneratedText ? "Use Aplicar ajuste para gerar uma nova versao usando essa instrucao." : "Use Gerar texto para criar a primeira versao."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" onClick={saveManual} disabled={loadingAction !== null || !hasGeneratedText}>
            {loadingAction === "manual" ? <Loader2 size={16} className="animate-spin" /> : <Save size={16} />}
            Salvar edição manual
          </Button>
          <Button onClick={generate} disabled={loadingAction !== null}>
            {loadingAction === "generate" ? <Loader2 size={16} className="animate-spin" /> : hasGeneratedText ? <Wand2 size={16} /> : <Send size={16} />}
            {loadingAction === "generate" ? "Processando..." : hasGeneratedText ? "Aplicar ajuste" : "Gerar texto"}
          </Button>
          <Button variant="secondary" onClick={approve} disabled={!hasGeneratedText || loadingAction !== null} data-hotkey="aprovar" title="Atalho: tecla A">
            {loadingAction === "approve" ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />} Aprovar texto
          </Button>
        </div>
        {message && (
          <div className="flex items-center gap-2 rounded-card bg-[color:color-mix(in_srgb,var(--info)_12%,transparent)] px-3 py-2 text-sm font-medium text-[color:var(--info)]">
            {loadingAction && <Loader2 size={15} className="animate-spin" />}
            {message}
          </div>
        )}
        {error && <p className="rounded-card bg-[color:color-mix(in_srgb,var(--danger)_12%,transparent)] px-3 py-2 text-sm font-medium text-[color:var(--danger)]">{error}</p>}
      </div>
    </Card>
  );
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
