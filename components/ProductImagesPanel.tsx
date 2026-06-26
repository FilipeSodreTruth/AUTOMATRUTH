"use client";

import { useCallback, useEffect, useState } from "react";
import JSZip from "jszip";
import { Check, Download, ImageIcon, Loader2, Plus, RefreshCw, X } from "lucide-react";
import { Button, Card } from "@/components/ui";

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
};

// Slots canonicos (mesma ordem do robo / codex-image-lib).
const SLOTS: { key: string; label: string }[] = [
  { key: "1-fundo-branco", label: "Fundo branco" },
  { key: "2-especificacoes", label: "Especificacoes" },
  { key: "3-avaliacoes", label: "Avaliacoes" },
  { key: "4-ambientada", label: "Ambientada" }
];

const STATUS_BADGE: Record<string, { text: string; className: string }> = {
  generating: { text: "Gerando...", className: "bg-sky-100 text-sky-700" },
  pending_review: { text: "Aguardando revisao", className: "bg-amber-100 text-amber-700" },
  approved: { text: "Aprovada", className: "bg-emerald-100 text-emerald-700" },
  rejected: { text: "Rejeitada - sera refeita", className: "bg-red-100 text-red-700" }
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
  // Completo = 4 imagens da IA e nenhuma ainda gerando -> para de atualizar sozinho.
  const complete = generated >= 4 && aiVisible.every((image) => image.status !== "generating");

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch(`/api/products/${productId}/images`);
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.ok && Array.isArray(data.images)) {
        setImages(data.images.map((i: any) => ({ slot: i.slot, label: i.label ?? null, status: i.status, publicUrl: i.publicUrl ?? null })));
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
    if (!window.confirm("Remover esta foto propria?")) return;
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

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <ImageIcon size={18} className="text-sky-600" />
        <h2 className="mr-auto text-base font-semibold">Imagens geradas (IA)</h2>
        <span className="rounded-full bg-sky-100 px-2.5 py-1 text-xs font-semibold text-sky-700">{approved}/4 aprovadas</span>
        <button
          onClick={refresh}
          disabled={refreshing}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          title="Verificar se chegou imagem nova"
        >
          <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} /> Atualizar
        </button>
        <button
          onClick={downloadAll}
          disabled={downloading || downloadable.length === 0}
          className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          title="Baixar todas as imagens geradas"
        >
          {downloading ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} Baixar todas (.zip)
        </button>
      </div>

      {!complete && (
        <p className="mb-3 text-xs text-sky-600">Atualizando sozinho a cada 30s ate as 4 ficarem prontas... (ou clique em Atualizar)</p>
      )}
      {message && (
        <p className={`mb-3 text-sm ${message.type === "error" ? "text-red-600" : "text-emerald-600"}`}>{message.text}</p>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {SLOTS.map((slotDef) => {
          const image = bySlot.get(slotDef.key);
          const badge = image ? STATUS_BADGE[image.status] ?? STATUS_BADGE.pending_review : null;
          const busy = busySlot === slotDef.key;
          return (
            <div key={slotDef.key} className="flex flex-col gap-2">
              <div className="relative aspect-square overflow-hidden rounded-[10px] border border-slate-200 bg-slate-50">
                {image?.publicUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <a href={image.publicUrl} target="_blank" rel="noreferrer">
                    <img src={image.publicUrl} alt={slotDef.label} className="h-full w-full object-cover" />
                  </a>
                ) : image?.status === "generating" ? (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-xs text-sky-500">
                    <Loader2 size={20} className="animate-spin" />
                    <span>Gerando...</span>
                  </div>
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-xs text-slate-400">
                    <ImageIcon size={20} />
                    <span>Pendente</span>
                  </div>
                )}
              </div>

              <p className="text-xs font-medium text-slate-700">{slotDef.label}</p>

              {image?.publicUrl ? (
                <>
                  {badge && (
                    <span className={`inline-flex w-fit rounded-full px-2 py-0.5 text-[11px] font-semibold ${badge.className}`}>
                      {badge.text}
                    </span>
                  )}
                  <div className="flex gap-1.5">
                    <Button
                      variant="primary"
                      className="h-8 flex-1 px-2 text-xs"
                      disabled={busy || image.status === "approved"}
                      onClick={() => setStatus(slotDef.key, "approved")}
                    >
                      {busy ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                      Aprovar
                    </Button>
                    <Button
                      variant="secondary"
                      className="h-8 px-2 text-xs"
                      disabled={busy || image.status === "rejected"}
                      onClick={() => {
                        setRejectingSlot(rejectingSlot === slotDef.key ? null : slotDef.key);
                        setReason("");
                      }}
                      title="Rejeitar - escreva o que corrigir e o robo refaz"
                    >
                      <X size={14} />
                    </Button>
                  </div>

                  {/* Campo de motivo (mini-prompt de correcao) ao rejeitar. */}
                  {rejectingSlot === slotDef.key && (
                    <div className="mt-1 space-y-1.5 rounded-md border border-red-200 bg-red-50/60 p-2">
                      <textarea
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        rows={3}
                        autoFocus
                        placeholder="O que deu errado? Ex.: cor diferente do produto, faltou a embalagem, texto com erro... (opcional)"
                        className="w-full resize-y rounded-md border border-slate-200 bg-white p-2 text-xs leading-5 outline-none focus:border-red-300"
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
                          className="text-xs font-medium text-slate-500 hover:text-slate-700"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </>
              ) : image?.status === "generating" ? (
                <span className="inline-flex w-fit items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                  <Loader2 size={11} className="animate-spin" /> Gerando no robo...
                </span>
              ) : (
                <span className="text-[11px] text-slate-400">Sera gerada pelo robo</span>
              )}
            </div>
          );
        })}
      </div>

      {/* Fotos PROPRIAS extras: a IA gera as 4, voce soma as suas. Entram no anuncio
          junto (aprovadas). Diferente de "Ja tenho minhas fotos" (que pula a IA). */}
      <div className="mt-5 border-t border-slate-200 pt-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h3 className="mr-auto text-sm font-semibold text-slate-700">
            Minhas fotos extras <span className="font-normal text-slate-400">— entram no anuncio junto das 4 da IA</span>
          </h3>
          <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
            {uploading ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Adicionar foto
            <input type="file" accept="image/*" multiple className="hidden" onChange={handleUpload} disabled={uploading} />
          </label>
        </div>

        {extras.length > 0 ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {extras.map((image) => (
              <div key={image.slot} className="flex flex-col gap-2">
                <div className="relative aspect-square overflow-hidden rounded-[10px] border border-slate-200 bg-slate-50">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <a href={image.publicUrl as string} target="_blank" rel="noreferrer">
                    <img src={image.publicUrl as string} alt="Foto propria" className="h-full w-full object-cover" />
                  </a>
                  <button
                    type="button"
                    onClick={() => removeExtra(image.slot)}
                    className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-slate-500 shadow hover:text-red-600"
                    title="Remover foto"
                  >
                    <X size={13} />
                  </button>
                </div>
                <span className="inline-flex w-fit rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">Foto propria</span>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-400">Nenhuma foto propria adicionada. Use “Adicionar foto” para somar fotos suas as 4 da IA.</p>
        )}
      </div>

      <p className="mt-4 text-xs text-slate-500">
        As imagens sao geradas pelo robo (Codex) na sua maquina. Slots <strong>pendentes</strong> ou{" "}
        <strong>rejeitados</strong> entram automaticamente na proxima rodada do robo.
        {generated === 0 && " Rode o robo de imagens para gerar as 4."}
      </p>
    </Card>
  );
}
