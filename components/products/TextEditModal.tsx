"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Check, Loader2, Wand2, X } from "lucide-react";
import { AiGeneration, MercadoLivreCandidate, ProductReview, ReviewDecision } from "@prisma/client";
import { ProductPhotoGptButton } from "@/components/ProductPhotoGptButton";
import { Button, Textarea } from "@/components/ui";
import { candidateImageUrls } from "@/lib/candidate-media";
import { resolveCandidateMainLink } from "@/lib/ml-links";
import { htmlToPlainText, plainTextToHtml } from "@/components/products/text-html";

// Modal de edicao do texto gerado (titulo SEO + descricao + ajuste com IA).
// Extraido VERBATIM de components/dashboard/DashboardProductGrid.tsx
// (linhas 64-69, 309-397, 700-756), incluindo o ProductPhotoGptButton com
// photoDisabledReason (linhas 582-589, 742-749). Diferencas de contrato:
// - setActiveModalId(null) vira onClose();
// - setStatusOverrides(...) vira onStatusChange(productId, status) — o caller
//   mantem os statusOverrides dele.
// O estado interno continua indexado por productId (Record) para manter os
// corpos das funcoes identicos aos do grid de origem.

// Candidato ENXUTO: a lista de produtos nao carrega mais rawData/attributes
// (86% do payload, ninguem lia) - ver lib/product-queue.ts.
export type TextEditModalCandidate = Pick<
  MercadoLivreCandidate,
  "id" | "imageUrl" | "pictures" | "permalink" | "mlItemId" | "mlProductId" | "title" | "name"
>;

export type TextEditModalProduct = Pick<ProductReview, "id" | "originalName"> & {
  decisions?: Array<Pick<ReviewDecision, "id" | "decision" | "candidateId"> & { candidate: TextEditModalCandidate | null }>;
  candidates?: TextEditModalCandidate[];
  aiGenerations?: Array<Pick<AiGeneration, "titleSeo" | "descriptionHtml">>;
};

export function TextEditModal({
  product,
  onClose,
  onStatusChange
}: {
  product: TextEditModalProduct;
  onClose: () => void;
  onStatusChange: (productId: string, status: string) => void;
}) {
  const router = useRouter();
  const [aiAdjusting, setAiAdjusting] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, { titleSeo: string; descriptionHtml: string }>>({});
  const [instructions, setInstructions] = useState<Record<string, string>>({});
  const [messages, setMessages] = useState<Record<string, { type: "success" | "error"; text: string }>>({});
  const [adjustScope, setAdjustScope] = useState<"all" | "title" | "description">("all");

  const initialDrafts = useMemo(() => {
    const map: Record<string, { titleSeo: string; descriptionHtml: string }> = {};
    const ai = product.aiGenerations?.[0];
    map[product.id] = {
      titleSeo: ai?.titleSeo ?? "",
      descriptionHtml: htmlToPlainText(ai?.descriptionHtml ?? "")
    };
    return map;
  }, [product]);

  function getDraft(productId: string) {
    return drafts[productId] ?? initialDrafts[productId] ?? { titleSeo: "", descriptionHtml: "" };
  }

  function setDraft(productId: string, patch: Partial<{ titleSeo: string; descriptionHtml: string }>) {
    const current = getDraft(productId);
    setDrafts((prev) => ({ ...prev, [productId]: { ...current, ...patch } }));
  }

  function setInstruction(productId: string, value: string) {
    setInstructions((prev) => ({ ...prev, [productId]: value }));
  }

  async function approveText(productId: string) {
    const draft = getDraft(productId);
    setMessages((prev) => ({ ...prev, [productId]: { type: "success", text: "Aprovando texto..." } }));
    const response = await fetch(`/api/products/${productId}/ai-approval`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        status: "ai_approved",
        titleSeo: draft.titleSeo,
        descriptionHtml: plainTextToHtml(draft.descriptionHtml)
      })
    });
    if (!response.ok) {
      setMessages((prev) => ({ ...prev, [productId]: { type: "error", text: "Falha ao aprovar texto." } }));
      return;
    }
    onStatusChange(productId, "ai_approved");
    setMessages((prev) => ({ ...prev, [productId]: { type: "success", text: "Texto aprovado." } }));
    router.refresh();
    onClose();
  }

  async function applyAiAdjustment(productId: string) {
    const draft = getDraft(productId);
    const instruction = instructions[productId] ?? "";
    setAiAdjusting((prev) => ({ ...prev, [productId]: true }));
    setMessages((prev) => ({ ...prev, [productId]: { type: "success", text: "Aplicando ajuste com IA..." } }));
    const response = await fetch(`/api/products/${productId}/generate-ai`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        operatorInstruction: instruction || "Ajustar o texto atual mantendo os dados confirmados.",
        currentTitleSeo: draft.titleSeo,
        currentDescriptionHtml: plainTextToHtml(draft.descriptionHtml),
        scope: adjustScope
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok) {
      setMessages((prev) => ({ ...prev, [productId]: { type: "error", text: data.error || "Falha ao aplicar ajuste com IA." } }));
      setAiAdjusting((prev) => ({ ...prev, [productId]: false }));
      return;
    }
    setDraft(productId, {
      titleSeo: data.titleSeo ?? draft.titleSeo,
      descriptionHtml: htmlToPlainText(data.descriptionHtml ?? plainTextToHtml(draft.descriptionHtml))
    });
    onStatusChange(productId, "ai_generated");
    setMessages((prev) => ({ ...prev, [productId]: { type: "success", text: "Ajuste aplicado." } }));
    setAiAdjusting((prev) => ({ ...prev, [productId]: false }));
  }

  const latestDecision = product.decisions?.[0];
  const photoCandidate = latestDecision?.candidate ?? null;
  const ai = product.aiGenerations?.[0];
  const hasAi = Boolean(ai?.titleSeo || ai?.descriptionHtml);
  const draft = getDraft(product.id);
  const message = messages[product.id];
  const photoImageUrls = candidateImageUrls(photoCandidate);
  const photoDisabledReason = !photoCandidate
    ? "Vincule um anuncio antes de criar foto no GPT."
    : photoImageUrls.length === 0
      ? "O anúncio vinculado não tem fotos disponíveis."
      : !draft.descriptionHtml.trim()
        ? "Gere ou salve a descrição antes de criar foto no GPT."
        : "";

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{ background: "var(--overlay)" }} role="dialog" aria-modal="true" aria-label={product.originalName}>
      <div className="flex h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-card border shadow-xl" style={{ borderColor: "var(--line)", background: "var(--panel)" }}>
        <div className="flex items-center justify-between border-b px-5 py-4" style={{ borderColor: "var(--line)" }}>
          <h3 className="text-lg font-semibold" style={{ color: "var(--ink)" }}>{product.originalName}</h3>
          <button className="inline-flex h-9 w-9 items-center justify-center rounded-full border hover:bg-[color:var(--line)]" style={{ borderColor: "var(--line)" }} onClick={() => onClose()} aria-label="Fechar modal">
            <X size={18} />
          </button>
        </div>
        {/* Coluna que encolhe: a descricao ocupa a sobra, o resto cabe em notebook sem rolar. */}
        <div className="flex min-h-0 flex-1 flex-col overflow-auto p-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Título SEO</p>
              <span className="text-xs font-semibold tabular-nums" style={{ color: titleCountColor(draft.titleSeo.length) }}>
                {draft.titleSeo.length}/60 caracteres{draft.titleSeo.length > 60 ? " · acima do limite do Mercado Livre" : draft.titleSeo.length >= 50 && draft.titleSeo.length <= 60 ? " · ideal" : ""}
              </span>
            </div>
            <Textarea
              value={draft.titleSeo}
              onChange={(event) => setDraft(product.id, { titleSeo: event.target.value })}
              className="mb-4 min-h-[64px] w-full text-base"
            />
            <p className="mb-2 text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Descrição em texto normal</p>
            <Textarea
              value={draft.descriptionHtml}
              onChange={(event) => setDraft(product.id, { descriptionHtml: event.target.value })}
              className="min-h-[160px] w-full flex-1 text-sm"
            />
            <p className="mb-2 mt-4 text-xs font-semibold uppercase" style={{ color: "var(--muted)" }}>Instrução para ajuste com IA</p>
            <Textarea
              value={instructions[product.id] ?? ""}
              onChange={(event) => setInstruction(product.id, event.target.value)}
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
              <Button variant="secondary" onClick={() => applyAiAdjustment(product.id)} disabled={aiAdjusting[product.id]}>
                {aiAdjusting[product.id] ? <Loader2 size={16} className="animate-spin" /> : <Wand2 size={16} />}
                {aiAdjusting[product.id] ? "Ajustando..." : "Aplicar ajuste"}
              </Button>
              {hasAi && (
                <Button onClick={() => approveText(product.id)} title="Salva o texto atual e aprova" style={{ background: "var(--ok)", boxShadow: "none" }}>
                  <Check size={16} /> Aprovar texto
                </Button>
              )}
              <ProductPhotoGptButton
                productTitle={draft.titleSeo || product.originalName}
                description={draft.descriptionHtml}
                candidateId={photoCandidate?.id}
                imageUrls={photoImageUrls}
                marketplaceUrl={photoCandidate ? resolveCandidateMainLink(photoCandidate) : ""}
                disabledReason={photoDisabledReason}
              />
              <Button variant="danger" onClick={() => onClose()}>Fechar</Button>
            </div>
            {message && <p className="mt-3 text-sm font-medium" style={{ color: message.type === "error" ? "var(--danger)" : "var(--ok)" }}>{message.text}</p>}
        </div>
      </div>
    </div>
  );
}

// Cor do contador de titulo: verde no ideal (50-60), ambar abaixo, vermelho
// acima do limite de 60 caracteres do Mercado Livre.
function titleCountColor(length: number) {
  if (length > 60) return "var(--danger)";
  if (length >= 50) return "var(--ok)";
  return "var(--muted)";
}
