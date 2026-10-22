"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import JSZip from "jszip";
import { Check, CheckCheck, Download, ImageIcon, ImageUp, Loader2, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Chip, Panel } from "@/components/hud";
import { Button, Input } from "@/components/ui";
import type { Tone } from "@/lib/hud";
import { CATEGORY_REFERENCE_PHOTOS_ENABLED } from "@/lib/feature-flags";
import { imageThumb } from "@/lib/image-thumb";
import { countsAsRequiredPhoto } from "@/lib/image-roles";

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
  // Aviso de checagem automatica de fidelidade (so 4-ambientada, ver
  // lib/image-fidelity-check.ts). So sinaliza - nunca muda o status.
  fidelityWarning?: string | null;
  // Ideia de foto aceita pelo operador (slots 5/6): JSON { texto, tipo, fotoBase, fotoBaseUrl }.
  // Ver lib/foto-ideas.ts.
  ideaBrief?: string | null;
  styleReferenceUrl?: string | null;
};

// Uma sugestao de foto vinda de /api/products/[id]/foto-ideas.
type FotoIdeia = {
  titulo: string;
  oQueMostra: string;
  porQue: string;
  tipo: "foto" | "arte";
  fotoBase: number;
  evidencia: string;
  jaExiste: boolean;
};

// Slots canonicos (mesma ordem do robo / codex-image-lib).
const SLOTS: { key: string; label: string }[] = [
  { key: "1-fundo-branco", label: "Fundo branco" },
  { key: "2-especificacoes", label: "Especificações" },
  { key: "3-avaliacoes", label: "Avaliações" },
  { key: "4-ambientada", label: "Ambientada" }
];

// Slots EXTRAS opcionais (5/6): nascem da categoria do produto (fotos de
// referencia definidas na gestao de categorias, nao mais upload manual aqui)
// - nunca contam no "X/4" nem na checagem de completo.
const REFERENCE_SLOTS: { key: string; label: string }[] = [
  { key: "5-referencia-1", label: "Referência 1" },
  { key: "6-referencia-2", label: "Referência 2" }
];

const STATUS_BADGE: Record<string, { text: string; tone: Tone }> = {
  queued: { text: "Na fila, aguardando o robô", tone: "info" },
  generating: { text: "Gerando...", tone: "info" },
  pending_review: { text: "Aguardando revisão", tone: "warn" },
  approved: { text: "Aprovada", tone: "ok" },
  rejected: { text: "Rejeitada - será refeita", tone: "danger" },
  discarded: { text: "Descartada - fora do anúncio", tone: "muted" },
  cancelled: { text: "Geração cancelada", tone: "muted" },
  error: { text: "Erro - suba outra referência", tone: "danger" }
};

// Galeria de revisao das imagens geradas pela IA (robo Codex). Mostra os 4 slots,
// com aprovar/rejeitar por imagem. Atualiza sozinha (poll 30s) enquanto faltam
// imagens, tem botao de atualizar manual e de baixar todas - sem recarregar a pagina.
export function ProductImagesPanel({
  productId, productName, images: initialImages, categories, currentCategoryId,
  manualReferenceMode, manualReferencePhoto1Url, manualReferencePhoto2Url,
  referenceSlotsEnabled = false, requiredPhotoCount = 4
}: {
  productId: string;
  productName?: string;
  requiredPhotoCount?: number;
  // Slots 5/6 liberados pra ESTE usuario neste projeto (interno + projeto que nao
  // e de conta cliente). Decidido no servidor - ver app/products/[id]/page.tsx.
  referenceSlotsEnabled?: boolean;
  images: ProductImageItem[];
  categories: { id: string; name: string; needsExtraPhotos: boolean; referencePhoto1Url: string | null; referencePhoto2Url: string | null }[];
  currentCategoryId: string | null;
  manualReferenceMode: boolean;
  manualReferencePhoto1Url: string | null;
  manualReferencePhoto2Url: string | null;
}) {
  // Duas condicoes independentes: a feature existe no sistema (flag global) E este
  // usuario/projeto tem direito a ela (conta cliente nao tem - ver page.tsx).
  const mostraSlots56 = CATEGORY_REFERENCE_PHOTOS_ENABLED && referenceSlotsEnabled;
  const [images, setImages] = useState<ProductImageItem[]>(initialImages);
  // O estado nasce da prop e so era atualizado pelo poll/refresh interno. Quando
  // OUTRO componente muda as imagens do produto (o painel da tabela de medidas
  // chama router.refresh apos gerar), o server manda lista nova e a galeria
  // precisa acompanhar - senao a arte so aparecia depois de um F5.
  useEffect(() => {
    setImages(initialImages);
  }, [initialImages]);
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
  // Upload das fotos extras no mesmo formato do painel de fotos de referencia:
  // arrastar varias de uma vez ou colar link (Drive etc.).
  const extraFileRef = useRef<HTMLInputElement | null>(null);
  const [extraDragging, setExtraDragging] = useState(false);
  const [extraUrl, setExtraUrl] = useState("");
  const [categoryId, setCategoryId] = useState(currentCategoryId);
  const [savingCategory, setSavingCategory] = useState(false);
  const [manualMode, setManualModeFlag] = useState(manualReferenceMode);
  const [manualPhoto1, setManualPhoto1] = useState(manualReferencePhoto1Url);
  const [manualPhoto2, setManualPhoto2] = useState(manualReferencePhoto2Url);
  const [manualBusySlot, setManualBusySlot] = useState<1 | 2 | null>(null);
  // Slot com o campo de link aberto (null = nenhum), e o que foi digitado nele.
  const [linkSlot, setLinkSlot] = useState<1 | 2 | null>(null);
  const [linkUrl, setLinkUrl] = useState("");
  // Sugestoes de foto do nicho. NAO sao persistidas: existem enquanto a tela esta
  // aberta (ver ponytail em app/api/products/[id]/foto-ideas/route.ts).
  const [ideias, setIdeias] = useState<FotoIdeia[] | null>(null);
  // As fotos de referencia na ordem em que o modelo numerou (foto_base 1 = [0]).
  const [fotosDaSugestao, setFotosDaSugestao] = useState<string[]>([]);
  const [pedindoIdeias, setPedindoIdeias] = useState(false);
  const [aceitandoIdeia, setAceitandoIdeia] = useState<number | null>(null);

  // Referência rejeitada mantém os controles de cancelamento/troca, mas esconde
  // a foto recusada enquanto aguarda o robô. Os quatro slots seguem como antes.
  const visible = images
    .filter((image) => image.status !== "rejected" || REFERENCE_SLOTS.some(s => s.key === image.slot))
    .map(image => image.status === "rejected" ? { ...image, publicUrl: null } : image);
  const bySlot = new Map(visible.map((image) => [image.slot, image]));
  // Os quatro slots universais continuam sendo gerados como antes; qualquer foto
  // aprovada, inclusive referencias IA e uploads extra, completa a meta do projeto.
  const isAiSlot = (slot: string) => SLOTS.some((s) => s.key === slot);
  const aiVisible = visible.filter((image) => isAiSlot(image.slot));
  const extras = visible.filter((image) => image.slot.startsWith("extra-") && image.publicUrl);
  const generated = aiVisible.length;
  const approvedRaw = visible.filter((image) => image.status === "approved" && countsAsRequiredPhoto(image.slot, requiredPhotoCount)).length;
  // Projetos antigos mantem a regra historica de reduzir o alvo ao descartar;
  // projetos novos ainda precisam chegar a seis com outras fotos aprovadas.
  const descartadas = visible.filter((image) => image.status === "discarded" && countsAsRequiredPhoto(image.slot, requiredPhotoCount)).length;
  const necessarias = Math.max(1, requiredPhotoCount - (requiredPhotoCount === 4 ? descartadas : 0));
  const approved = Math.min(approvedRaw, necessarias);
  // "Todas" de verdade: nao so o que esta visivel (aprovada/pendente/descartada) -
  // inclui ate a rejeitada, pra "baixar todas" nunca deixar foto de fora so por
  // causa do status. As extras (slot extra-*) ja vem aqui, sem filtro a mais.
  const downloadable = images.filter((image) => image.publicUrl);
  // Referências rejeitadas também estão pendentes de regeração pelo robô.
  const refGenerating = mostraSlots56 && images.some(
    (image) =>
      REFERENCE_SLOTS.some((s) => s.key === image.slot) &&
      (image.status === "queued" || image.status === "generating" || image.status === "rejected")
  );
  // Completo = 4 imagens da IA prontas E nenhum slot de referencia em geracao -> para de atualizar sozinho.
  const complete = generated >= 4 && aiVisible.every((image) => image.status !== "generating") && !refGenerating;
  // Slots com imagem pronta (tem foto) mas ainda nao aprovada - alvo do botao "Aprovar todas".
  const approvableSlots = SLOTS.filter((s) => {
    const image = bySlot.get(s.key);
    return Boolean(image?.publicUrl) && image?.status !== "approved" && image?.status !== "discarded";
  });

  // Tabela de medidas (conjunto roupa, slot "tabela-medidas" - fora de SLOTS/ALL_SLOTS
  // de proposito, ver lib/image-sets.ts): so existe quando o operador gerou pelo painel
  // de tabela de medidas (Task 4). Usa `images` (nao `visible`) para continuar aparecendo
  // rejeitada - diferente do robo, aqui NAO ha "proxima rodada" automatica: o operador
  // corrige os numeros no painel acima e clica em "Gerar tabela" de novo, porque a arte
  // e desenhada por codigo (mesmos numeros = mesma imagem sempre).
  const sizeChartRaw = images.find((image) => image.slot === "tabela-medidas") ?? null;
  const sizeChartVisible = bySlot.get("tabela-medidas");

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const response = await fetch(`/api/products/${productId}/images`);
      const data = await response.json().catch(() => ({}));
      if (response.ok && data.ok && Array.isArray(data.images)) {
        setImages(data.images.map((i: any) => ({ slot: i.slot, label: i.label ?? null, status: i.status, publicUrl: i.publicUrl ?? null, updatedAt: i.updatedAt, ideaBrief: i.ideaBrief ?? null, styleReferenceUrl: i.styleReferenceUrl ?? null })));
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

  async function setStatus(slot: string, status: "approved" | "rejected" | "discarded" | "cancelled", reasonText = "") {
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
      if (status === "cancelled") setMessage({ type: "success", text: "Geração cancelada. Troque a referência ou escolha outra sugestão abaixo. O resultado anterior será ignorado." });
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
      const failedSlots: string[] = [];
      for (const image of downloadable) {
        try {
          const res = await fetch(image.publicUrl as string);
          if (!res.ok) throw new Error(String(res.status));
          dir.file(`${image.slot}.png`, await res.blob());
        } catch {
          failedSlots.push(image.slot);
        }
      }
      if (failedSlots.length === downloadable.length) {
        throw new Error("Nenhuma imagem pode ser baixada.");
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
      if (failedSlots.length) {
        setMessage({ type: "error", text: `ZIP baixado sem ${failedSlots.length} imagem(ns): ${failedSlots.join(", ")}.` });
      }
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao baixar as imagens." });
    } finally {
      setDownloading(false);
    }
  }

  // Adiciona fotos PROPRIAS extras (somam as 4 da IA; entram no export aprovadas).
  async function handleUpload(files: FileList | null) {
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
      if (extraFileRef.current) extraFileRef.current.value = "";
    }
  }

  // Foto extra por link (Drive etc.) - mesma rota, corpo JSON { url }.
  async function addExtraUrl() {
    const link = extraUrl.trim();
    if (!link) return;
    setUploading(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/products/${productId}/extra-images`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: link })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao salvar o link.");
      setExtraUrl("");
      await refresh();
      setMessage({ type: "success", text: "Foto adicionada." });
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao salvar o link." });
    } finally {
      setUploading(false);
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

  // Troca a categoria do produto - as fotos extras (slots 5/6) vem da referencia
  // da categoria escolhida, nao mais de upload manual (ver PATCH /category, Task 7).
  async function changeCategory(next: string) {
    const nextId = next || null;
    const previousManualMode = manualMode;
    setSavingCategory(true);
    setCategoryId(nextId);
    setManualModeFlag(false);
    try {
      const response = await fetch(`/api/products/${productId}/category`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ categoryId: nextId })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao trocar a categoria.");
      await refresh();
    } catch (error) {
      setCategoryId(currentCategoryId);
      setManualModeFlag(previousManualMode);
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao trocar a categoria." });
    } finally {
      setSavingCategory(false);
    }
  }

  // Liga/desliga o modo "foto manual" - PATCH separado de changeCategory porque
  // nao troca categoryId por outro categoryId, troca por um modo diferente.
  async function toggleManualMode(enabled: boolean) {
    const previousCategoryId = categoryId;
    setSavingCategory(true);
    setManualModeFlag(enabled);
    if (enabled) setCategoryId(null);
    try {
      const response = await fetch(`/api/products/${productId}/manual-reference-mode`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao atualizar o modo de foto.");
      await refresh();
    } catch (error) {
      setManualModeFlag(!enabled);
      if (enabled) setCategoryId(previousCategoryId);
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao atualizar o modo de foto." });
    } finally {
      setSavingCategory(false);
    }
  }

  async function uploadManualPhoto(slot: 1 | 2, file: File) {
    setManualBusySlot(slot);
    setMessage(null);
    try {
      const form = new FormData();
      form.append("slot", String(slot));
      form.append("replaceReference", "true");
      form.append("file", file);
      const response = await fetch(`/api/products/${productId}/manual-reference-photo`, { method: "POST", body: form });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao enviar a foto.");
      if (slot === 1) setManualPhoto1(data.manualReferencePhoto1Url);
      else setManualPhoto2(data.manualReferencePhoto2Url);
      await refresh();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao enviar a foto." });
    } finally {
      setManualBusySlot(null);
    }
  }

  async function saveManualPhotoLink(slot: 1 | 2, url: string) {
    setManualBusySlot(slot);
    setMessage(null);
    try {
      const response = await fetch(`/api/products/${productId}/manual-reference-photo`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ slot, url, replaceReference: true })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao salvar o link.");
      setLinkSlot(null);
      setLinkUrl("");
      if (slot === 1) setManualPhoto1(data.manualReferencePhoto1Url);
      else setManualPhoto2(data.manualReferencePhoto2Url);
      await refresh();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao salvar o link." });
    } finally {
      setManualBusySlot(null);
    }
  }

  // Pede as sugestoes de foto do nicho (uma chamada de IA, ~10 ideias). So sugere:
  // nada e gerado ate o operador aceitar uma delas num slot.
  async function pedirIdeias() {
    setPedindoIdeias(true);
    setMessage(null);
    try {
      const response = await fetch(`/api/products/${productId}/foto-ideas`, { method: "POST" });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao pedir sugestões.");
      setIdeias(Array.isArray(data.ideias) ? data.ideias : []);
      setFotosDaSugestao(Array.isArray(data.fotos) ? data.fotos : []);
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao pedir sugestões." });
    } finally {
      setPedindoIdeias(false);
    }
  }

  // Aceita uma ideia num dos 2 slots extras. Substituir a ideia de um slot que ja
  // tem imagem refaz aquela imagem (o slot volta pra fila do robo).
  async function aceitarIdeia(indice: number, slot: 1 | 2) {
    const ideia = ideias?.[indice];
    if (!ideia) return;
    setAceitandoIdeia(indice);
    setMessage(null);
    try {
      const response = await fetch(`/api/products/${productId}/foto-ideas/aceitar`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        // A URL que a tela MOSTROU: o servidor confere contra a lista atual e
        // recusa se as fotos de referencia mudaram desde a sugestao.
        body: JSON.stringify({ slot, ideia, fotoBaseUrl: fotosDaSugestao[ideia.fotoBase - 1] ?? "" })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data.ok) throw new Error(data.error || "Falha ao aceitar a sugestão.");
      setMessage({ type: "success", text: `Ideia aceita na Referência ${slot} — o robô vai gerar na próxima rodada.` });
      await refresh();
    } catch (error) {
      setMessage({ type: "error", text: error instanceof Error ? error.message : "Falha ao aceitar a sugestão." });
    } finally {
      setAceitandoIdeia(null);
    }
  }

  function replacementControls(slotNum: 1 | 2) {
    const replacementBusy = manualBusySlot === slotNum;
    return <>
      <label
        className="inline-flex cursor-pointer items-center justify-center gap-1 rounded-control border px-2 py-1.5 text-xs font-medium hover:bg-[color:var(--line)]"
        style={{ borderColor: "var(--line)", color: "var(--ink)" }}
      >
        {replacementBusy ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Trocar referência
        <input
          type="file"
          aria-label={`Trocar referência ${slotNum}`}
          accept="image/*"
          className="hidden"
          disabled={replacementBusy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void uploadManualPhoto(slotNum, file);
          }}
        />
      </label>
      <button
        type="button"
        disabled={replacementBusy}
        onClick={() => {
          setLinkSlot(linkSlot === slotNum ? null : slotNum);
          setLinkUrl("");
        }}
        className="text-xs font-medium hover:underline"
        style={{ color: "var(--info)" }}
      >
        {linkSlot === slotNum ? "Cancelar" : "Colar link"}
      </button>
      {linkSlot === slotNum && (
        <div className="flex flex-col gap-1.5 rounded-control border p-1.5" style={{ borderColor: "var(--line)" }}>
          <Input
            value={linkUrl}
            onChange={(event) => setLinkUrl(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && linkUrl.trim()) void saveManualPhotoLink(slotNum, linkUrl.trim());
            }}
            placeholder="https://..."
            className="h-8 text-xs"
            autoFocus
          />
          <Button
            variant="secondary"
            className="h-8 px-2 text-xs"
            disabled={replacementBusy || !linkUrl.trim()}
            onClick={() => void saveManualPhotoLink(slotNum, linkUrl.trim())}
          >
            Salvar link
          </Button>
        </div>
      )}
    </>;
  }

  function cancelControl(slot: string, status?: string) {
    if (!["queued", "generating", "rejected"].includes(status ?? "")) return null;
    return <Button variant="secondary" className="h-8 w-full px-2 text-xs" disabled={busySlot === slot} onClick={() => void setStatus(slot, "cancelled")}>
      <X size={13} /> Cancelar geração
    </Button>;
  }

  const selectedCategory = categories.find((c) => c.id === categoryId) ?? null;
  // Texto da ideia aceita em cada slot 5/6 (so pra mostrar na galeria).
  const ideaTextoDoSlot = (slotKey: string): string | null => {
    const bruto = bySlot.get(slotKey)?.ideaBrief;
    if (!bruto) return null;
    try {
      return String(JSON.parse(bruto)?.texto || "") || null;
    } catch {
      return null;
    }
  };
  // Um slot 5/6 alimentado por IDEIA aparece mesmo sem categoria e fora do modo
  // foto manual - senao a imagem geraria e nunca apareceria na tela.
  const temReferenciaDefinida = REFERENCE_SLOTS.some((s) => ideaTextoDoSlot(s.key) || bySlot.get(s.key)?.styleReferenceUrl);

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <ImageIcon size={18} style={{ color: "var(--info)" }} />
        <h2 className="mr-auto text-base font-semibold" style={{ color: "var(--ink)" }}>Fotos aprovadas</h2>
        <Chip tone="info">{approved}/{necessarias} aprovadas</Chip>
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
          title="Baixar todas as fotos do produto (IA + extras + referência)"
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
      {requiredPhotoCount > 4 && (
        <p className="mb-3 text-xs" style={{ color: "var(--muted)" }}>
          Este projeto exige {requiredPhotoCount} fotos aprovadas. As 4 imagens base são geradas pela IA; referências e fotos extras aprovadas também completam a meta.
        </p>
      )}
      {message && (
        <p className="mb-3 text-sm" style={{ color: message.type === "error" ? "var(--danger)" : "var(--ok)" }}>{message.text}</p>
      )}

      <div data-lightbox-group className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        {SLOTS.map((slotDef) => {
          const image = bySlot.get(slotDef.key);
          const badge = image ? STATUS_BADGE[image.status] ?? STATUS_BADGE.pending_review : null;
          const busy = busySlot === slotDef.key;
          return (
            <div key={slotDef.key} data-image-slot={slotDef.key} className="flex flex-col gap-2">
              <div className="relative aspect-square overflow-hidden rounded-control border" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
                {image?.publicUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <a href={image.publicUrl} target="_blank" rel="noreferrer">
                    <img src={imageThumb(image.publicUrl, 384)} alt={slotDef.label} className="h-full w-full object-cover" />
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
                  {image.fidelityWarning && (
                    <Chip tone="warn" title={image.fidelityWarning}>⚠ IA suspeita: {image.fidelityWarning}</Chip>
                  )}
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
                    {/* Descartar: tira a foto do anúncio e NÃO pede outra no lugar
                        (rejeitar sempre gera uma nova, e às vezes o revisor
                        simplesmente não quer aquela foto). Reversível: clicar em
                        Aprovar devolve a foto pro anúncio. */}
                    <Button
                      variant="secondary"
                      className="h-8 px-2 text-xs"
                      disabled={busy || bulkApproving || image.status === "discarded"}
                      onClick={() => setStatus(slotDef.key, "discarded")}
                      title="Descartar - não usar esta foto no anúncio e não gerar outra"
                    >
                      <Trash2 size={14} />
                    </Button>
                  </div>

                  {/* Campo de motivo (mini-prompt de correcao) ao rejeitar. */}
                  {rejectingSlot === slotDef.key && (
                    <RejectReasonBox
                      reason={reason}
                      onReason={setReason}
                      busy={busy}
                      onConfirm={() => setStatus(slotDef.key, "rejected", reason)}
                      onCancel={() => { setRejectingSlot(null); setReason(""); }}
                    />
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
            Minhas fotos extras <span className="font-normal" style={{ color: "var(--muted)" }}>{requiredPhotoCount > 4 ? `— ajudam a completar as ${requiredPhotoCount} exigidas junto às 4 da IA` : "— entram no anúncio junto das 4 da IA"}</span>
          </h3>
        </div>

        {extras.length > 0 ? (
          <div data-lightbox-group className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            {extras.map((image) => (
              <div key={image.slot} className="flex flex-col gap-2">
                <div className="relative aspect-square overflow-hidden rounded-control border" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <a href={image.publicUrl as string} target="_blank" rel="noreferrer">
                    <img src={imageThumb(image.publicUrl as string, 384)} alt="Foto própria" className="h-full w-full object-cover" />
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
          <p className="text-xs" style={{ color: "var(--muted)" }}>Nenhuma foto própria adicionada — some fotos suas às 4 da IA abaixo.</p>
        )}

        {/* Mesmo formato de envio das fotos de referencia (OwnImagesPanel):
            arrastar varias de uma vez ou colar um link. */}
        <input
          ref={extraFileRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(event) => handleUpload(event.target.files)}
        />
        <div
          onClick={() => !uploading && extraFileRef.current?.click()}
          onDragOver={(event) => { event.preventDefault(); setExtraDragging(true); }}
          onDragLeave={() => setExtraDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setExtraDragging(false);
            if (event.dataTransfer.files?.length) void handleUpload(event.dataTransfer.files);
          }}
          className="mt-3 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-control border-2 border-dashed px-4 py-5 text-center transition-colors"
          style={extraDragging
            ? { borderColor: "var(--ok)", background: "color-mix(in srgb, var(--ok) 10%, transparent)" }
            : { borderColor: "var(--line)" }}
        >
          {uploading ? <Loader2 size={18} className="animate-spin" style={{ color: "var(--muted)" }} /> : <ImageUp size={18} style={{ color: "var(--muted)" }} />}
          <span className="text-sm font-medium" style={{ color: "var(--ink)" }}>Arraste as fotos aqui ou clique para escolher (várias de uma vez)</span>
          <span className="text-xs" style={{ color: "var(--muted)" }}>PNG, JPG ou WEBP</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className="text-xs" style={{ color: "var(--muted)" }}>ou cole um link (Drive, etc.):</span>
          <Input
            value={extraUrl}
            onChange={(event) => setExtraUrl(event.target.value)}
            onKeyDown={(event) => { if (event.key === "Enter") void addExtraUrl(); }}
            placeholder="https://..."
            className="h-9 min-w-0 flex-1"
          />
          <Button variant="secondary" onClick={() => void addExtraUrl()} disabled={uploading || !extraUrl.trim()}>Salvar link</Button>
        </div>
      </div>

      {/* Imagens EXTRAS por referencia (slots 5/6): definidas pela CATEGORIA do
          produto, nao por upload manual - todos os produtos da mesma categoria
          reaproveitam a mesma referencia de estilo (ver gestao de categorias).
          Geradas pelo ROBO local (Codex, R$0) desde 2026-08-25, nao mais pela chave
          paga. Sao OPCIONAIS: nunca seguram a exportacao pro ERP. */}
      {mostraSlots56 && (
      <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--line)" }}>
        <h3 className="mb-1 text-sm font-semibold" style={{ color: "var(--ink)" }}>
          Imagens extras por referência <span className="font-normal" style={{ color: "var(--muted)" }}>— {manualMode ? "definidas manualmente" : "definidas pela categoria do produto"}</span>
        </h3>
        <label className="mt-2 block text-xs font-medium" style={{ color: "var(--muted)" }}>
          Categoria
          <select
            className="mt-1 h-9 w-full max-w-xs rounded-control border px-2 text-sm"
            style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
            value={manualMode ? "manual" : categoryId ?? ""}
            disabled={savingCategory}
            onChange={(event) => {
              const value = event.target.value;
              if (value === "manual") void toggleManualMode(true);
              else void changeCategory(value);
            }}
          >
            <option value="">Sem categoria</option>
            <option value="manual">Foto manual</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>
                {category.name}{!category.needsExtraPhotos ? " (sem fotos extra)" : ""}
              </option>
            ))}
          </select>
        </label>
        {manualMode ? (
          <p className="mt-2 text-xs" style={{ color: "var(--info)" }}>Modo foto manual ativo — defina as 2 fotos abaixo, valem só para este produto.</p>
        ) : !temReferenciaDefinida && !selectedCategory ? (
          <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>Sem categoria: este produto só gera slots 5/6 por sugestão de foto (abaixo).</p>
        ) : !temReferenciaDefinida && !selectedCategory?.needsExtraPhotos ? (
          <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>Essa categoria não precisa de fotos extra.</p>
        ) : !temReferenciaDefinida && (!selectedCategory?.referencePhoto1Url || !selectedCategory?.referencePhoto2Url) ? (
          <p className="mt-2 text-xs" style={{ color: "var(--warn)" }}>Essa categoria ainda não tem as 2 fotos de referência definidas — fale com o admin.</p>
        ) : (
          <div data-lightbox-group className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {REFERENCE_SLOTS.map((slotDef, index) => {
              const image = bySlot.get(slotDef.key);
              const badge = image ? STATUS_BADGE[image.status] ?? STATUS_BADGE.pending_review : null;
              const ideaTexto = ideaTextoDoSlot(slotDef.key);
              const previewUrl = image?.publicUrl ?? image?.styleReferenceUrl ?? (index === 0 ? selectedCategory?.referencePhoto1Url ?? null : selectedCategory?.referencePhoto2Url ?? null);
              return (
                <div key={slotDef.key} data-image-slot={slotDef.key} className="flex flex-col gap-2">
                  <div className="relative aspect-square overflow-hidden rounded-control border" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
                    {image?.publicUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <a href={image.publicUrl} target="_blank" rel="noreferrer">
                        <img src={imageThumb(image.publicUrl, 384)} alt={slotDef.label} className="h-full w-full object-cover" />
                      </a>
                    ) : image?.status === "generating" || image?.status === "queued" || image?.status === "rejected" ? (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-xs" style={{ color: "var(--info)" }}>
                        <Loader2 size={20} className="animate-spin" />
                        <span>{image.status !== "generating" ? "Na fila..." : "Gerando..."}</span>
                      </div>
                    ) : image?.status === "error" ? (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-xs" style={{ color: "var(--danger)" }}>
                        <X size={20} />
                        <span>Erro ao gerar</span>
                      </div>
                    ) : previewUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={imageThumb(previewUrl, 384)} alt="Referência da categoria" className="h-full w-full object-cover opacity-60" />
                    ) : null}
                  </div>
                  <p className="text-xs font-medium" style={{ color: "var(--ink)" }}>{slotDef.label}</p>
                  {ideaTexto && (
                    <p className="text-[11px] leading-snug" style={{ color: "var(--info)" }}>Ideia: {ideaTexto}</p>
                  )}
                  {image?.publicUrl ? (
                    <>
                    <div className="flex gap-1.5">
                      <Button variant="primary" className="h-8 flex-1 px-2 text-xs" disabled={busySlot === slotDef.key || bulkApproving || image.status === "approved"} onClick={() => setStatus(slotDef.key, "approved")}>
                        <Check size={14} /> Aprovar
                      </Button>
                      <Button variant="secondary" className="h-8 px-2 text-xs" disabled={busySlot === slotDef.key || bulkApproving || image.status === "rejected"} onClick={() => { setRejectingSlot(rejectingSlot === slotDef.key ? null : slotDef.key); setReason(""); }} title="Rejeitar - escreva o que corrigir e o robo refaz">
                        <X size={14} />
                      </Button>
                      </div>
                      {rejectingSlot === slotDef.key && (
                        <RejectReasonBox
                          reason={reason}
                          onReason={setReason}
                          busy={busySlot === slotDef.key}
                          onConfirm={() => setStatus(slotDef.key, "rejected", reason)}
                          onCancel={() => { setRejectingSlot(null); setReason(""); }}
                        />
                      )}
                    </>
                  ) : image?.status === "generating" || image?.status === "queued" || image?.status === "rejected" ? (
                    <Chip tone="info">{image.status !== "generating" ? "Na fila, aguardando o robô" : "Gerando..."}</Chip>
                  ) : image?.status === "cancelled" ? (
                    <Chip tone="muted">Geração cancelada</Chip>
                  ) : image?.status === "error" ? (
                    <Button
                      variant="secondary"
                      className="h-8 w-full px-2 text-xs"
                      disabled={savingCategory}
                      onClick={() => changeCategory(categoryId ?? "")}
                    >
                      <RefreshCw size={13} /> Tentar de novo
                    </Button>
                  ) : (
                    <span className="text-[11px]" style={{ color: "var(--muted)" }}>Prévia da categoria</span>
                  )}
                  {cancelControl(slotDef.key, image?.status)}
                  {replacementControls((index + 1) as 1 | 2)}
                </div>
              );
            })}
          </div>
        )}
        {manualMode && (
          <div data-lightbox-group className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
            {REFERENCE_SLOTS.map((slotDef, index) => {
              const slotNum = (index + 1) as 1 | 2;
              const image = bySlot.get(slotDef.key);
              const manualUrl = slotNum === 1 ? manualPhoto1 : manualPhoto2;
              const busy = manualBusySlot === slotNum;
              return (
                <div key={slotDef.key} data-image-slot={slotDef.key} className="flex flex-col gap-2">
                  <div className="relative aspect-square overflow-hidden rounded-control border" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
                    {image?.publicUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <a href={image.publicUrl} target="_blank" rel="noreferrer">
                        <img src={imageThumb(image.publicUrl, 384)} alt={slotDef.label} className="h-full w-full object-cover" />
                      </a>
                    ) : image?.status === "generating" || image?.status === "queued" || image?.status === "rejected" ? (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-xs" style={{ color: "var(--info)" }}>
                        <Loader2 size={20} className="animate-spin" />
                        <span>{image.status !== "generating" ? "Na fila..." : "Gerando..."}</span>
                      </div>
                    ) : manualUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={imageThumb(manualUrl, 384)} alt="Foto manual" className="h-full w-full object-cover opacity-60" />
                    ) : (
                      <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-xs" style={{ color: "var(--muted)" }}>
                        <ImageIcon size={20} />
                        <span>Sem foto</span>
                      </div>
                    )}
                  </div>
                  <p className="text-xs font-medium" style={{ color: "var(--ink)" }}>{slotDef.label}</p>
                  {/* Modo foto manual: a imagem gerada a partir da referencia tambem
                      passa pela revisao humana, igual as 4 (aprovar / rejeitar com
                      motivo). Sem isso o slot 5/6 gerava e ficava sem saida. */}
                  {image?.publicUrl && (
                    <>
                      <div className="flex gap-1.5">
                        <Button variant="primary" className="h-8 flex-1 px-2 text-xs" disabled={busySlot === slotDef.key || bulkApproving || image.status === "approved"} onClick={() => setStatus(slotDef.key, "approved")}>
                          <Check size={14} /> Aprovar
                        </Button>
                        <Button variant="secondary" className="h-8 px-2 text-xs" disabled={busySlot === slotDef.key || bulkApproving || image.status === "rejected"} onClick={() => { setRejectingSlot(rejectingSlot === slotDef.key ? null : slotDef.key); setReason(""); }} title="Rejeitar - escreva o que corrigir e o robo refaz">
                          <X size={14} />
                        </Button>
                      </div>
                      {rejectingSlot === slotDef.key && (
                        <RejectReasonBox
                          reason={reason}
                          onReason={setReason}
                          busy={busySlot === slotDef.key}
                          onConfirm={() => setStatus(slotDef.key, "rejected", reason)}
                          onCancel={() => { setRejectingSlot(null); setReason(""); }}
                        />
                      )}
                    </>
                  )}
                  {cancelControl(slotDef.key, image?.status)}
                  {image?.status === "cancelled" && <Chip tone="muted">Geração cancelada</Chip>}
                  {replacementControls(slotNum)}
                </div>
              );
            })}
          </div>
        )}

        {/* SUGESTAO DE FOTOS POR NICHO: a IA olha as fotos reais e lista o que um
            anuncio deste nicho costuma ter (outro angulo, macro no material, o kit
            separado). So sugere - o operador aceita ate 2, que sao os slots 5/6.
            A lista nao e salva: sai daqui e ela se vai (ver a rota). */}
        <div className="mt-4 border-t pt-3" style={{ borderColor: "var(--line)" }}>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" className="h-8 px-2 text-xs" disabled={pedindoIdeias} onClick={() => void pedirIdeias()}>
              {pedindoIdeias ? <Loader2 size={13} className="animate-spin" /> : <ImageIcon size={13} />}
              {ideias ? "Sugerir de novo" : "Sugerir fotos"}
            </Button>
            <span className="text-[11px]" style={{ color: "var(--muted)" }}>
              A IA lê as fotos e sugere o que falta pro nicho. Você aceita até 2 (Referência 1 e 2).
            </span>
          </div>

          {ideias && ideias.length === 0 && (
            <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>
              Nenhuma sugestão desta vez — as fotos atuais já cobrem o que dava pra mostrar sem inventar.
            </p>
          )}

          {ideias && ideias.length > 0 && (
            <ul className="mt-3 flex flex-col gap-2">
              {ideias.map((ideia, indice) => (
                <li
                  key={`${ideia.titulo}-${indice}`}
                  className="flex flex-col gap-1.5 rounded-control border p-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
                  style={{ borderColor: "var(--line)" }}
                >
                  {/* A foto de referencia de onde a ideia saiu: o operador confere de
                      relance se o detalhe pedido esta mesmo nela. */}
                  {fotosDaSugestao[ideia.fotoBase - 1] && (
                    <a href={fotosDaSugestao[ideia.fotoBase - 1]} target="_blank" rel="noreferrer" className="shrink-0" title={`Foto de referência ${ideia.fotoBase}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={imageThumb(fotosDaSugestao[ideia.fotoBase - 1], 128)}
                        alt={`Foto de referência ${ideia.fotoBase}`}
                        className="h-14 w-14 rounded-control border object-cover"
                        style={{ borderColor: "var(--line)" }}
                      />
                    </a>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold" style={{ color: "var(--ink)" }}>
                      {ideia.titulo}
                      {ideia.jaExiste && (
                        <span className="ml-1.5 font-normal" style={{ color: "var(--muted)" }}>— o produto já tem uma foto assim</span>
                      )}
                    </p>
                    {ideia.oQueMostra && <p className="text-[11px] leading-snug" style={{ color: "var(--muted)" }}>{ideia.oQueMostra}</p>}
                    {ideia.evidencia && (
                      <p className="text-[11px] leading-snug" style={{ color: "var(--muted)" }}>
                        <span className="font-medium" style={{ color: "var(--ink)" }}>Na foto {ideia.fotoBase}:</span> {ideia.evidencia}
                      </p>
                    )}
                    {ideia.porQue && <p className="text-[11px] leading-snug" style={{ color: "var(--info)" }}>{ideia.porQue}</p>}
                  </div>
                  <div className="flex shrink-0 gap-1.5">
                    {([1, 2] as const).map((slotNum) => (
                      <Button
                        key={slotNum}
                        variant="secondary"
                        className="h-8 px-2 text-xs"
                        disabled={aceitandoIdeia !== null}
                        title={`Gerar esta foto na Referência ${slotNum}`}
                        onClick={() => void aceitarIdeia(indice, slotNum)}
                      >
                        {aceitandoIdeia === indice ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />} Ref. {slotNum}
                      </Button>
                    ))}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      )}

      {/* Tabela de medidas (conjunto roupa): desenhada por codigo, nao pelo robo -
          fora da conta de fotos obrigatorias de proposito. */}
      {sizeChartRaw && (
        <div className="mt-5 border-t pt-4" style={{ borderColor: "var(--line)" }}>
          <h3 className="mb-1 text-sm font-semibold" style={{ color: "var(--ink)" }}>
            Tabela de medidas <span className="font-normal" style={{ color: "var(--muted)" }}>— desenhada pelo sistema, sem IA</span>
          </h3>
          <p className="mb-3 text-xs" style={{ color: "var(--muted)" }}>
            A arte é sempre igual pros mesmos números — rejeitar aqui não gera "outra versão". Para corrigir, ajuste os
            centímetros no painel de tabela de medidas acima e clique em &quot;Gerar tabela&quot; de novo.
          </p>
          <div data-lightbox-group className="grid grid-cols-2 gap-4 sm:grid-cols-4">
            <div className="flex flex-col gap-2">
              <div className="relative aspect-square overflow-hidden rounded-control border" style={{ borderColor: "var(--line)", background: "color-mix(in srgb, var(--line) 30%, transparent)" }}>
                {sizeChartVisible?.publicUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <a href={sizeChartVisible.publicUrl} target="_blank" rel="noreferrer">
                    <img src={imageThumb(sizeChartVisible.publicUrl, 384)} alt="Tabela de medidas" className="h-full w-full object-cover" />
                  </a>
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-center text-xs" style={{ color: "var(--muted)" }}>
                    <ImageIcon size={20} />
                    <span>Sem imagem</span>
                  </div>
                )}
              </div>
              {sizeChartVisible?.publicUrl ? (
                <>
                  {(() => {
                    const badge = STATUS_BADGE[sizeChartVisible.status] ?? STATUS_BADGE.pending_review;
                    return <Chip tone={badge.tone}>{badge.text}</Chip>;
                  })()}
                  <div className="flex gap-1.5">
                    <Button
                      variant="primary"
                      className="h-8 flex-1 px-2 text-xs"
                      disabled={busySlot === "tabela-medidas" || bulkApproving || sizeChartVisible.status === "approved"}
                      onClick={() => setStatus("tabela-medidas", "approved")}
                    >
                      {busySlot === "tabela-medidas" ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                      Aprovar
                    </Button>
                    <Button
                      variant="secondary"
                      className="h-8 px-2 text-xs"
                      disabled={busySlot === "tabela-medidas" || bulkApproving}
                      onClick={() => {
                        setRejectingSlot(rejectingSlot === "tabela-medidas" ? null : "tabela-medidas");
                        setReason("");
                      }}
                      title="Rejeitar - corrija os números no painel acima e gere de novo"
                    >
                      <X size={14} />
                    </Button>
                  </div>
                  {rejectingSlot === "tabela-medidas" && (
                    <RejectReasonBox
                      reason={reason}
                      onReason={setReason}
                      busy={busySlot === "tabela-medidas"}
                      onConfirm={() => setStatus("tabela-medidas", "rejected", reason)}
                      onCancel={() => { setRejectingSlot(null); setReason(""); }}
                    />
                  )}
                </>
              ) : (
                <p className="text-xs" style={{ color: "var(--warn)" }}>
                  Rejeitada — corrija os números no painel de tabela de medidas acima e clique em &quot;Gerar tabela&quot; de novo.
                </p>
              )}
            </div>
          </div>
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

// Mini-prompt de correcao ao rejeitar um slot. Compartilhado pelas 4 imagens e
// pelas extras por referencia (5/6): o texto vira ProductImage.rejectionReason,
// que o robo/worker le como instrucao na hora de refazer aquele slot.
function RejectReasonBox({
  reason, onReason, busy, onConfirm, onCancel
}: {
  reason: string;
  onReason: (value: string) => void;
  busy: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      className="mt-1 space-y-1.5 rounded-card border p-2"
      style={{ borderColor: "color-mix(in srgb, var(--danger) 35%, transparent)", background: "color-mix(in srgb, var(--danger) 8%, transparent)" }}
    >
      <textarea
        value={reason}
        onChange={(event) => onReason(event.target.value)}
        rows={3}
        autoFocus
        placeholder="Peça outra cena, ângulo ou composição. Ex.: mostrar o produto em uma bancada de oficina. Vazio = o robô cria uma versão diferente."
        className="w-full resize-y rounded-control border p-2 text-xs leading-5 outline-none"
        style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
      />
      <div className="flex items-center gap-2">
        <Button variant="secondary" className="h-7 flex-1 px-2 text-xs" disabled={busy} onClick={onConfirm}>
          <X size={13} /> Recusar e gerar outra
        </Button>
        <button
          type="button"
          onClick={onCancel}
          className="text-xs font-medium hover:opacity-80"
          style={{ color: "var(--muted)" }}
        >
          Cancelar
        </button>
      </div>
    </div>
  );
}
