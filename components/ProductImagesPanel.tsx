"use client";

import { useCallback, useEffect, useState } from "react";
import JSZip from "jszip";
import { Check, CheckCheck, Download, ImageIcon, Link2, Loader2, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Chip, Panel } from "@/components/hud";
import { Button, Input } from "@/components/ui";
import type { Tone } from "@/lib/hud";
import { CATEGORY_REFERENCE_PHOTOS_ENABLED } from "@/lib/feature-flags";

// Nome de pasta/arquivo seguro a partir do nome do produto da planilha.
function safeName(value: string) {
  return (
    value
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .toLowerCase()
      .slice(0, 60) || "produto"
  );
}

export type ProductImageItem = {
  slot: string;
  label: string | null;
  status: string;
  publicUrl: string | null;
  updatedAt: string;
};

// Slot 5/6 "generating" nao tem timeout de abandono (ver lib/text-image-eligibility.ts
// pendingReferenceSlots) - fica assim ate o worker revisitar o produto, o que pode
// demorar dependendo do tamanho da fila PAGA compartilhada do time (mesma lane dos
// cards 2/3, e das fotos 1/4 em conta cliente). Sem isso a tela mostra "Gerando..."
// tanto pro primeiro segundo quanto pra quem esta ha 20min esperando a vez.
const REFERENCE_QUEUE_THRESHOLD_MS = 2 * 60 * 1000;
function isQueued(image: ProductImageItem | undefined) {
  if (!image || image.status !== "generating") return false;
  return Date.now() - new Date(image.updatedAt).getTime() > REFERENCE_QUEUE_THRESHOLD_MS;
}

// Slots canonicos (mesma ordem do robo / codex-image-lib).
const SLOTS: { key: string; label: string }[] = [
  { key: "1-fundo-branco", label: "Fundo branco" },
  { key: "2-especificacoes", label: "Especificações" },
  { key: "3-avaliacoes", label: "Avaliações" },
  { key: "4-ambientada", label: "Ambientada" }
];

// Slots EXTRAS opcionais (5/6): nascem de uma imagem de referencia visual
// subida pelo operador - nunca contam no "X/4" nem na checagem de completo.
const REFERENCE_SLOTS: { key: string; label: string }[] = [
  { key: "5-referencia-1", label: "Referência 1" },
  { key: "6-referencia-2", label: "Referência 2" }
];

const STATUS_BADGE: Record<string, { text: string; tone: Tone }> = {
  generating: { text: "Gerando...", tone: "info" },
  pending_review: { text: "Aguardando revisão", tone: "warn" },
  approved: { text: "Aprovada", tone: "ok" },
  rejected: { text: "Rejeitada - será refeita", tone: "danger" },
  error: { text: "Erro - suba outra referência", tone: "danger" }
};

// Galeria de revisao das imagens geradas pela IA (robo Codex). Mostra os 4 slots,
// com aprovar/rejeitar por imagem. Atualiza sozinha (poll 30s) enquanto faltam
// imagens, tem botao de atualizar manual e de baixar todas - sem recarregar a pagina.
export function ProductImagesPanel({ productId, productName, images: initialImages }: { productId: string; productName?: string; images: ProductImageItem[] }) {
  const [images, setImages] = useState<ProductImageItem[]>(initialImages);
  const [busySlot, setBusySlot] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [downloading, setDownloading] = useState(false);
  // Slot em modo "rejeitar": mostra o campo de motivo (mini-prompt de correcao).
  const [rejectingSlot, setRejectingSlot] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [uploading, setUploading] = useState(false);
  const [bulkApproving, setBulkApproving] = useState(false);
  // Slot da foto propria aguardando confirmacao de remocao (ConfirmDialog).
  const [removingSlot, setRemovingSlot] = useState<string | null>(null);
  const [uploadingRefSlot, setUploadingRefSlot] = useState<string | null>(null);
  const [removingRefSlot, setRemovingRefSlot] = useState<string | null>(null);
  const [draggingRefSlot, setDraggingRefSlot] = useState<string | null>(null);
  const [refUrlInputs, setRefUrlInputs] = useState<Record<string, string>>({});

  // Rejeitada nao aparece mais: o slot volta a "sera gerada pelo robo".
  const visible = images.filter((image) => image.status !== "rejected");
  const bySlot = new Map(visible.map((image) => [image.slot, image]));
  // Os 4 slots da IA vs fotos PROPRIAS extras (slot "extra-*"). Os contadores e o
  // "completo" olham SO os da IA - extras nao contam como "X/4" nem param o poll.
  const isAiSlot = (slot: string) => SLOTS.some((s) => s.key === slot);
  const aiVisible = visible.filter((image) => isAiSlot(image.slot));
  const extras = visible.filter((image) => image.slot.startsWith("extra-") && image.publicUrl);
  const generated = aiVisible.length;
  const approved = aiVisible.filter((image) => image.status === "approved").length;
  const downloadable = visible.filter((image) => image.publicUrl);
  // Usa `images` (nao `visible`) porque um slot de referencia rejeitado ainda esta
  // pendente de regeracao pro worker (ver lib/text-image-eligibility.ts pendingReferenceSlots)
  // mas ja foi removido de `visible` pelo filtro de status !== "rejected".
  const refGenerating = CATEGORY_REFERENCE_PHOTOS_ENABLED && images.some(
    (image) =>
      REFERENCE_SLOTS.some((s) => s.key === image.slot) &&
      (image.status === "generating" || image.status === "rejected")
  );
  // Completo = 4 imagens da IA prontas E nenhum slot de referencia em geracao -> para de atualizar sozinho.
  const complete = generated >= 4 && aiVisible.every((image) => image.status !== "generating") && !refGenerating;
  // Slots com imagem pronta (tem foto) mas ainda nao aprovada - alvo do botao "Aprovar todas".
  const approvableSlots = SLOTS.filter((s) => {
    const image = bySlot.get(s.key);
    return Boolean(image?.publicUrl) && image?.status !== "approved";
  });

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch(`/api/products/${productId}/images`);
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.ok && Array.isArray(data.images)) {
        setImages(data.images.map((i: any) => ({ slot: i.slot, label: i.label ?? null, status: i.status, publicUrl: i.publicUrl ?? null, updatedAt: i.updatedAt })));
      }
    } catch {
      /* silencioso - é um poll */
    } finally {
      setRefreshing(false);
    }
  }, [productId]);

  // Poll a cada 30s enquanto faltar imagem (para sozinho quando completa).
  useEffect(() => {
    if (complete) return;
    const id = setInterval(refresh, 30000);
    return () => clearInterval(id);
  }, [complete, refresh]);

  async function setStatus(slot: string, status: "approved" | "rejected", reasonText = "") {
    setBusySlot(slot);
    setMessage(null);
    setRejectingSlot(null);
    setReason("");
    // Rejeitada some na hora (otimista); o robo refaz na proxima rodada.
    if (status === "rejected") {
      setImages((prev) => prev.map((image) => (image.slot === slot ? { ...image, status: "rejected" } : image)));
    }
    try {
      const response = await fetch(`/api/products/${productId}/images`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slot, status, reason: reasonText })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao atualizar a imagem.");
      await refresh();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao atualizar a imagem." });
    } finally {
      setBusySlot(null);
    }
  }

  // Aprova de uma vez todo slot com foto pronta ainda nao aprovado (1 PATCH por
  // slot, em paralelo, so 1 refresh no final - evita 4 polls redundantes).
  async function approveAll() {
    if (!approvableSlots.length) return;
    setBulkApproving(true);
    setMessage(null);
    try {
      const results = await Promise.all(
        approvableSlots.map((s) =>
          fetch(`/api/products/${productId}/images`, {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ slot: s.key, status: "approved" })
          })
            .then((response) => response.json().catch(() => ({})).then((data) => ({ ok: response.ok && Boolean(data.ok) })))
            .catch(() => ({ ok: false }))
        )
      );
      await refresh();
      const failed = results.filter((r) => !r.ok).length;
      if (failed > 0) {
        setMessage({ type: "error", text: `Falha ao aprovar ${failed} de ${approvableSlots.length} imagem(ns).` });
      } else {
        setMessage({ type: "success", text: "Todas as imagens foram aprovadas." });
      }
    } finally {
      setBulkApproving(false);
    }
  }

  // Baixa todas num UNICO arquivo .zip com o nome do produto (extrai numa pasta).
  async function downloadAll() {
    if (!downloadable.length) return;
    setDownloading(true);
    setMessage(null);
    try {
      const folder = safeName(productName || "produto");
      const zip = new JSZip();
      const dir = zip.folder(folder) ?? zip;
      for (const image of downloadable) {
        const res = await fetch(image.publicUrl as string);
        dir.file(`${image.slot}.png`, await res.blob());
      }
      const blob = await zip.generateAsync({ type: "blob" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${folder}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao baixar as imagens." });
    } finally {
      setDownloading(false);
    }
  }

  // Adiciona fotos PROPRIAS extras (somam as 4 da IA; entram no export aprovadas).
  async function handleUpload(event: React.ChangeEvent<HTMLInputElement>) {
    const files = event.target.files;
    if (!files || !files.length) return;
    setUploading(true);
    setMessage(null);
    try {
      const form = new FormData();
      [...files].forEach((file) => form.append("files", file));
      const response = await fetch(`/api/products/${productId}/extra-images`, { method: "POST", body: form });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao enviar a foto.");
      await refresh();
      setMessage({ type: "success", text: "Foto(s) adicionada(s)." });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao enviar a foto." });
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  }

  async function removeExtra(slot: string) {
    setRemovingSlot(null);
    try {
      await fetch(`/api/products/${productId}/extra-images`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slot })
      });
      await refresh();
    } catch {
      /* silencioso */
    }
  }

  // Sobe a imagem de referencia (arquivo OU link) - a rota decide o slot livre
  // (5 ou 6) e ja cria a linha "gerando"; o worker pago pega dali e gera
  // automaticamente (sem etapa de revisao de prompt no meio).
  async function uploadRefFile(slot: string, file: File) {
    setUploadingRefSlot(slot);
    setMessage(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch(`/api/products/${productId}/style-reference-images`, { method: "POST", body: form });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao enviar a referência.");
      await refresh();
      setMessage({ type: "success", text: "Referência enviada. A imagem nova é gerada automaticamente." });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao enviar a referência." });
    } finally {
      setUploadingRefSlot(null);
    }
  }

  function handleRefUpload(slot: string, event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void uploadRefFile(slot, file);
  }

  function onRefDrop(slot: string, event: React.DragEvent) {
    event.preventDefault();
    setDraggingRefSlot(null);
    const file = event.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) void uploadRefFile(slot, file);
    else setMessage({ type: "error", text: "Solte um arquivo de imagem." });
  }

  async function saveRefUrl(slot: string) {
    const url = (refUrlInputs[slot] || "").trim();
    if (!url) return;
    setUploadingRefSlot(slot);
    setMessage(null);
    try {
      const response = await fetch(`/api/products/${productId}/style-reference-images`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao salvar o link.");
      setRefUrlInputs((current) => ({ ...current, [slot]: "" }));
      await refresh();
      setMessage({ type: "success", text: "Referência enviada. A imagem nova é gerada automaticamente." });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao salvar o link." });
    } finally {
      setUploadingRefSlot(null);
    }
  }

  async function removeRefSlot(slot: string) {
    setRemovingRefSlot(null);
    try {
      await fetch(`/api/products/${productId}/style-reference-images`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slot })
      });
      await refresh();
    } catch {
      /* silencioso */
    }
  }

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <ImageIcon size={18} style={{ color: "var(--info)" }} />
        <h2 className="mr-auto text-base font-semibold" style={{ color: "var(--ink)" }}>Imagens geradas (IA)</h2>
        <Chip tone="info">{approved}/4 aprovadas</Chip>
        <button
          onClick={refresh}
          disabled={refreshing}
          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium hover:bg-[color:var(--line)]"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
          title="Verificar se chegou imagem nova"
        >
          <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} /> Atualizar
        </button>
        <button
          onClick={downloadAll}
          disabled={downloading || downloadable.length === 0}
          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium hover:bg-[color:var(--line)] disabled:opacity-50"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
          title="Baixar todas as imagens geradas"
        >
          {downloading ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} Baixar todas (.zip)
        </button>
        <button
          onClick={approveAll}
          disabled={bulkApproving || approvableSlots.length === 0}
          className="inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium hover:bg-[color:var(--line)] disabled:opacity-50"
          style={{ borderColor: "var(--line)", color: "var(--ink)" }}
          title="Aprovar todas as imagens prontas de uma vez"
        >
          {bulkApproving ? <Loader2 size={13} className="animate-spin" /> : <CheckCheck size={13} />} Aprovar todas
        </button>
      </div>

      {!complete && (
        <p className="mb-3 text-xs" style={{ color: "var(--info)" }}>Atualizando sozinho a cada 30s ate as 4 ficarem prontas... (ou clique em Atualizar)</p>
      )}
      {message && (
        <p className="mb-3 text-sm" style={{ color: message.type === "error" ? "var(--danger)" : "var(--ok)" }}>{message.text}</p>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {SLOTS.map((slotDef) => {
          const image = bySlot.get(slotDef.key);
          const badge = image ? STATUS_BADGE[image.status] ?? STATUS_BADGE.pending_review : null;
          const busy = busySlot === slotDef.key;
          return (
            <div key={slotDef.key} className="flex flex-col gap-2">
              <div className="relative aspect-square overflow-hidden rounded-control border" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
                {image?.publicUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <a href={image.publicUrl} target="_blank" rel="noreferrer">
                    <img src={image.publicUrl} alt={slotDef.label} className="h-full w-full object-cover" />
                  </a>
                ) : image?.status === "generating" ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-xs" style={{ color: "var(--info)" }}>
                    <Loader2 size={20} className="animate-spin" />
                    <span>Gerando...</span>
                  </div>
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-xs" style={{ color: "var(--muted)" }}>
                    <ImageIcon size={20} />
                    <span>Pendente</span>
                  </div>
                )}
              </div>

              <p className="text-xs font-medium" style={{ color: "var(--ink)" }}>{slotDef.label}</p>

              {image?.publicUrl ? (
                <>
                  {badge && <Chip tone={badge.tone}>{badge.text}</Chip>}
                  <div className="flex gap-1.5">
                    <Button
                      variant="primary"
                      className="h-8 flex-1 px-2 text-xs"
                      disabled={busy || bulkApproving || image.status === "approved"}
                      onClick={() => setStatus(slotDef.key, "approved")}
                    >
                      {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                      Aprovar
                    </Button>
                    <Button
                      variant="secondary"
                      className="h-8 px-2 text-xs"
                      disabled={busy || bulkApproving || image.status === "rejected"}
                      onClick={() => {
                        setRejectingSlot(rejectingSlot === slotDef.key ? null : slotDef.key);
                        setReason("");
                      }}
                      title="Rejeitar - escreva o que corrigir e o robô refaz"
                    >
                      <X size={14} />
                    </Button>
                  </div>

                  {/* Campo de motivo (mini-prompt de correcao) ao rejeitar. */}
                  {rejectingSlot === slotDef.key && (
                    <div
                      className="mt-1 space-y-1.5 rounded-card border p-2"
                      style={{ borderColor: "color-mix(in srgb, var(--danger) 35%, transparent)", background: "color-mix(in srgb, var(--danger) 8%, transparent)" }}
                    >
                      <textarea
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        rows={3}
                        autoFocus
                        placeholder="O que deu errado? Ex.: cor diferente do produto, faltou a embalagem, texto com erro... (opcional)"
                        className="w-full resize-y rounded-control border p-2 text-xs leading-5 outline-none"
                        style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
                      />
                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          className="h-7 flex-1 px-2 text-xs"
                          disabled={busy}
                          onClick={() => setStatus(slotDef.key, "rejected", reason)}
                        >
                          <X size={13} /> Rejeitar e refazer
                        </Button>
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingSlot(null);
                            setReason("");
                          }}
                          className="text-xs font-medium hover:opacity-80"
                          style={{ color: "var(--muted)" }}
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : image?.status === "generating" ? (
                <Chip tone="info">Gerando no robô...</Chip>
              ) : (
                <span className="text-[11px]" style={{ color: "var(--muted)" }}>Será gerada pelo robô</span>
              )}
            </div>
          );
        })}
      </div>

      {/* Fotos PROPRIAS extras: a IA gera as 4, voce soma as suas. Entram no anuncio
          junto (aprovadas). Diferente de "Ja tenho minhas fotos" (que pula a IA). */}
      <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--line)" }}>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h3 className="mr-auto text-sm font-semibold" style={{ color: "var(--ink)" }}>
            Minhas fotos extras <span className="font-normal" style={{ color: "var(--muted)" }}>— entram no anúncio junto das 4 da IA</span>
          </h3>
          <label
            className="inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium hover:bg-[color:var(--line)]"
            style={{ borderColor: "var(--line)", color: "var(--ink)" }}
          >
            {uploading ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Adicionar foto
            <input type="file" accept="image/*" multiple className="hidden" onChange={handleUpload} disabled={uploading} />
          </label>
        </div>

        {extras.length > 0 ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {extras.map((image) => (
              <div key={image.slot} className="flex flex-col gap-2">
                <div className="relative aspect-square overflow-hidden rounded-control border" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <a href={image.publicUrl as string} target="_blank" rel="noreferrer">
                    <img src={image.publicUrl as string} alt="Foto própria" className="h-full w-full object-cover" />
                  </a>
                  <button
                    type="button"
                    onClick={() => setRemovingSlot(image.slot)}
                    className="absolute right-1 top-1 rounded-full p-1 shadow hover:opacity-80"
                    style={{ background: "var(--panel)", color: "var(--danger)" }}
                    title="Remover foto"
                  >
                    <X size={13} />
                  </button>
                </div>
                <Chip tone="ok">Foto própria</Chip>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs" style={{ color: "var(--muted)" }}>Nenhuma foto própria adicionada. Use “Adicionar foto” para somar fotos suas às 4 da IA.</p>
        )}
      </div>

      {/* Feature em standby (CATEGORY_REFERENCE_PHOTOS_ENABLED, ver lib/feature-flags.ts).
          Imagens EXTRAS por referencia visual: ate 2, opcionais. Sobe uma foto
          de outro produto/anuncio, a IA usa so o estilo/composicao dela (nunca
          a marca) pra gerar uma imagem nova do produto, com a paleta ja usada
          nas 4 imagens de cima. Sempre worker pago. */}
      {CATEGORY_REFERENCE_PHOTOS_ENABLED && (
      <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--line)" }}>
        <h3 className="mb-1 text-sm font-semibold" style={{ color: "var(--ink)" }}>
          Imagens extras por referência <span className="font-normal" style={{ color: "var(--muted)" }}>— até 2, opcionais</span>
        </h3>
        <p className="mb-3 text-xs" style={{ color: "var(--muted)" }}>
          Suba uma foto de outro produto/anúncio que você achou boa. A IA usa só o estilo e a composição dela (nunca a marca) para gerar uma imagem nova do seu produto.
        </p>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {REFERENCE_SLOTS.map((slotDef) => {
            const image = bySlot.get(slotDef.key);
            const badge = image ? STATUS_BADGE[image.status] ?? STATUS_BADGE.pending_review : null;
            const busy = busySlot === slotDef.key;
            return (
              <div key={slotDef.key} className="flex flex-col gap-2">
                <div className="relative aspect-square overflow-hidden rounded-control border" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
                  {image?.publicUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <a href={image.publicUrl} target="_blank" rel="noreferrer">
                      <img src={image.publicUrl} alt={slotDef.label} className="h-full w-full object-cover" />
                    </a>
                  ) : image?.status === "generating" ? (
                    <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-xs" style={{ color: "var(--info)" }}>
                      <Loader2 size={20} className="animate-spin" />
                      <span>{isQueued(image) ? "Na fila..." : "Gerando..."}</span>
                    </div>
                  ) : image?.status === "error" ? (
                    <label
                      className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-1 text-center text-xs transition-colors"
                      style={
                        draggingRefSlot === slotDef.key
                          ? { color: "var(--danger)", background: "color-mix(in srgb, var(--danger) 10%, transparent)" }
                          : { color: "var(--danger)" }
                      }
                      title="Falha ao processar a referência - suba outra imagem, arraste ou cole um link"
                      onDragOver={(event) => {
                        event.preventDefault();
                        setDraggingRefSlot(slotDef.key);
                      }}
                      onDragLeave={() => setDraggingRefSlot(null)}
                      onDrop={(event) => onRefDrop(slotDef.key, event)}
                    >
                      {uploadingRefSlot === slotDef.key ? <Loader2 size={20} className="animate-spin" /> : <Plus size={20} />}
                      <span>Erro - suba outra referência</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(event) => handleRefUpload(slotDef.key, event)}
                        disabled={uploadingRefSlot === slotDef.key}
                      />
                    </label>
                  ) : (
                    <label
                      className="flex h-full w-full cursor-pointer flex-col items-center justify-center gap-1 text-center text-xs transition-colors"
                      style={
                        draggingRefSlot === slotDef.key
                          ? { color: "var(--ok)", background: "color-mix(in srgb, var(--ok) 10%, transparent)" }
                          : { color: "var(--muted)" }
                      }
                      title="Clique, arraste uma imagem ou cole um link abaixo"
                      onDragOver={(event) => {
                        event.preventDefault();
                        setDraggingRefSlot(slotDef.key);
                      }}
                      onDragLeave={() => setDraggingRefSlot(null)}
                      onDrop={(event) => onRefDrop(slotDef.key, event)}
                    >
                      {uploadingRefSlot === slotDef.key ? <Loader2 size={20} className="animate-spin" /> : <Plus size={20} />}
                      <span>Arraste ou clique</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(event) => handleRefUpload(slotDef.key, event)}
                        disabled={uploadingRefSlot === slotDef.key}
                      />
                    </label>
                  )}
                </div>

                {!image?.publicUrl && image?.status !== "generating" && (
                  <div className="flex items-center gap-1">
                    <Link2 size={12} style={{ color: "var(--muted)" }} />
                    <Input
                      value={refUrlInputs[slotDef.key] || ""}
                      onChange={(event) => setRefUrlInputs((current) => ({ ...current, [slotDef.key]: event.target.value }))}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") void saveRefUrl(slotDef.key);
                      }}
                      placeholder="ou cole um link"
                      disabled={uploadingRefSlot === slotDef.key}
                      className="h-7 w-full min-w-0 px-2 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => void saveRefUrl(slotDef.key)}
                      disabled={uploadingRefSlot === slotDef.key || !(refUrlInputs[slotDef.key] || "").trim()}
                      className="shrink-0 rounded-control border px-2 py-1 text-[11px] font-medium hover:opacity-80 disabled:opacity-40"
                      style={{ borderColor: "var(--line)", color: "var(--ink)" }}
                    >
                      Usar
                    </button>
                  </div>
                )}

                <p className="text-xs font-medium" style={{ color: "var(--ink)" }}>{slotDef.label}</p>

                {image?.publicUrl ? (
                  <>
                    {badge && <Chip tone={badge.tone}>{badge.text}</Chip>}
                    <div className="flex gap-1.5">
                      <Button
                        variant="primary"
                        className="h-8 flex-1 px-2 text-xs"
                        disabled={busy || bulkApproving || image.status === "approved"}
                        onClick={() => setStatus(slotDef.key, "approved")}
                      >
                        {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                        Aprovar
                      </Button>
                      <Button
                        variant="secondary"
                        className="h-8 px-2 text-xs"
                        disabled={busy || bulkApproving || image.status === "rejected"}
                        onClick={() => {
                          setRejectingSlot(rejectingSlot === slotDef.key ? null : slotDef.key);
                          setReason("");
                        }}
                        title="Rejeitar - escreva o que corrigir e a IA refaz com a mesma referência"
                      >
                        <X size={14} />
                      </Button>
                      <button
                        type="button"
                        onClick={() => setRemovingRefSlot(slotDef.key)}
                        className="rounded-control border px-2 text-xs hover:opacity-80"
                        style={{ borderColor: "var(--line)", color: "var(--danger)" }}
                        title="Remover e trocar de referência"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    {rejectingSlot === slotDef.key && (
                      <div
                        className="mt-1 space-y-1.5 rounded-card border p-2"
                        style={{ borderColor: "color-mix(in srgb, var(--danger) 35%, transparent)", background: "color-mix(in srgb, var(--danger) 8%, transparent)" }}
                      >
                        <textarea
                          value={reason}
                          onChange={(event) => setReason(event.target.value)}
                          rows={3}
                          autoFocus
                          placeholder="O que deu errado? (opcional)"
                          className="w-full resize-y rounded-control border p-2 text-xs leading-5 outline-none"
                          style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
                        />
                        <div className="flex items-center gap-2">
                          <Button
                            variant="secondary"
                            className="h-7 flex-1 px-2 text-xs"
                            disabled={busy}
                            onClick={() => setStatus(slotDef.key, "rejected", reason)}
                          >
                            <X size={13} /> Rejeitar e refazer
                          </Button>
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingSlot(null);
                              setReason("");
                            }}
                            className="text-xs font-medium hover:opacity-80"
                            style={{ color: "var(--muted)" }}
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    )}
                  </>
                ) : image?.status === "generating" ? (
                  <Chip tone="info">{isQueued(image) ? "Na fila, aguardando processar" : "Gerando..."}</Chip>
                ) : image?.status === "error" ? (
                  <Chip tone="danger">Erro - suba outra referência</Chip>
                ) : (
                  <span className="text-[11px]" style={{ color: "var(--muted)" }}>Opcional</span>
                )}
              </div>
            );
          })}
        </div>
        <ConfirmDialog
          open={removingRefSlot !== null}
          title="Remover imagem extra"
          tone="danger"
          description="Remover esta imagem e a referência usada? Você pode subir outra depois."
          confirmLabel="Remover"
          onConfirm={() => removingRefSlot && removeRefSlot(removingRefSlot)}
          onCancel={() => setRemovingRefSlot(null)}
        />
      </div>
      )}

      <p className="mt-4 text-xs" style={{ color: "var(--muted)" }}>
        As imagens são geradas pelo robô (Codex) na sua máquina. Slots <strong>pendentes</strong> ou{" "}
        <strong>rejeitados</strong> entram automaticamente na próxima rodada do robô.
        {generated === 0 && " Rode o robô de imagens para gerar as 4."}
      </p>
      <ConfirmDialog
        open={removingSlot !== null}
        title="Remover foto própria"
        tone="danger"
        description="Remover esta foto própria?"
        confirmLabel="Remover"
        onConfirm={() => removingSlot && removeExtra(removingSlot)}
        onCancel={() => setRemovingSlot(null)}
      />
    </Panel>
  );
}
