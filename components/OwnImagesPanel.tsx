"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ImageUp, Loader2, Trash2 } from "lucide-react";
import { Panel } from "@/components/hud";
import { Button } from "@/components/ui";
import { imageThumb } from "@/lib/image-thumb";

// "Ja tenho minhas fotos": sobe as fotos proprias do produto. Quando ha fotos
// aqui, a IA NAO gera imagens e o export Bling usa estas direto. Fica compacto
// (colapsado) quando vazio, para nao poluir a pagina.
export function OwnImagesPanel({
  productId,
  initial,
  embedded = false,
  endpoint = "own-images",
  title,
  description,
  defaultOpen = false,
  reorderHint
}: {
  productId: string;
  initial: string[];
  embedded?: boolean;
  endpoint?: string;
  title?: string;
  description?: React.ReactNode;
  defaultOpen?: boolean;
  reorderHint?: React.ReactNode;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<string[]>(initial);
  const [open, setOpen] = useState(embedded || defaultOpen || initial.length > 0);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  // Reordenar por arrastar: indice sendo arrastado e indice sob o cursor.
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);

  async function uploadFiles(files: FileList | File[]) {
    const list = [...files].filter((f) => f.type.startsWith("image/"));
    if (!list.length) {
      setError("Selecione arquivos de imagem.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      list.forEach((f) => form.append("files", f));
      const res = await fetch(`/api/products/${productId}/${endpoint}`, { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha no upload.");
      setImages(data.images);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha no upload.");
    } finally {
      setBusy(false);
    }
  }

  async function addUrl() {
    const link = url.trim();
    if (!link) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/products/${productId}/${endpoint}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: link })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao salvar o link.");
      setImages(data.images);
      setUrl("");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao salvar o link.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(url: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/products/${productId}/${endpoint}`, {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao remover.");
      setImages(data.images);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao remover.");
    } finally {
      setBusy(false);
    }
  }

  // Persiste uma nova ordem (a ordem aqui e a que vai pro Bling; 1a foto = capa).
  async function persistOrder(next: string[], prev: string[]) {
    setImages(next); // otimista
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/products/${productId}/${endpoint}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ images: next })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao reordenar.");
      setImages(data.images);
      router.refresh();
    } catch (e) {
      setImages(prev); // desfaz
      setError(e instanceof Error ? e.message : "Falha ao reordenar.");
    } finally {
      setBusy(false);
    }
  }

  // Soltou a foto arrastada na posicao `target`: move e salva.
  function handleDrop(target: number) {
    const from = dragIndex;
    setDragIndex(null);
    setOverIndex(null);
    if (from === null || from === target) return;
    const prev = images;
    const next = [...images];
    const [moved] = next.splice(from, 1);
    next.splice(target, 0, moved);
    persistOrder(next, prev);
  }

  const body = (
    <Panel variant="flat" className="p-5">
      {!embedded && (
        <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 text-left">
          <ImageUp size={18} style={{ color: "var(--muted)" }} />
          <h2 className="mr-auto text-base font-semibold" style={{ color: "var(--ink)" }}>
            {title ?? "Já tenho minhas fotos"} {images.length > 0 ? `(${images.length})` : title ? "" : "(pular IA)"}
          </h2>
          <ChevronDown size={18} className={`transition-transform ${open ? "rotate-180" : ""}`} style={{ color: "var(--muted)" }} />
        </button>
      )}

      {open && (
        <div className={embedded ? "" : "mt-3"}>
          <p className="mb-3 text-sm" style={{ color: "var(--muted)" }}>
            {description ?? (
              <>
                Suba as fotos finais do produto (4 ou mais). Com fotos aqui, a <strong>IA não gera imagens</strong> para este produto e
                elas vão <strong>direto pro Bling</strong> no envio via API.
              </>
            )}
          </p>

          {images.length > 0 && (
            <>
              <p className="mb-1.5 text-xs" style={{ color: "var(--muted)" }}>
                {reorderHint ?? (
                  <>
                    <strong>Arraste</strong> as fotos para reordenar. A <strong>1ª (capa)</strong> é a ordem que vai pro Bling.
                  </>
                )}
              </p>
              <div data-lightbox-group className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
                {images.map((url, index) => (
                  <div
                    key={url}
                    draggable={!busy}
                    onDragStart={(e) => {
                      setDragIndex(index);
                      e.dataTransfer.effectAllowed = "move";
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (dragIndex !== null && overIndex !== index) setOverIndex(index);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      handleDrop(index);
                    }}
                    onDragEnd={() => {
                      setDragIndex(null);
                      setOverIndex(null);
                    }}
                    className="group relative aspect-square cursor-move overflow-hidden rounded-control border transition"
                    style={{
                      background: "color-mix(in srgb, var(--line) 30%, transparent)",
                      borderColor: overIndex === index && dragIndex !== null && dragIndex !== index ? "var(--ok)" : "var(--line)",
                      boxShadow: overIndex === index && dragIndex !== null && dragIndex !== index ? "0 0 0 2px var(--ok)" : "none",
                      opacity: dragIndex === index ? 0.4 : 1
                    }}
                    title="Clique para ampliar; arraste para reordenar"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={imageThumb(url, 384)} data-lightbox-src={url} alt={`Foto do produto ${index + 1}`} draggable={false} className="pointer-events-none h-full w-full object-contain" />
                    {index === 0 && (
                      <span
                        className="absolute left-1 top-1 rounded px-1 py-0.5 text-[9px] font-bold"
                        style={{ background: "var(--panel)", color: "var(--ok)" }}
                      >
                        CAPA
                      </span>
                    )}
                    <span className="absolute bottom-1 left-1 rounded bg-[color:var(--overlay)] px-1 text-[9px] font-semibold text-[color:var(--sidebar-text)]">{index + 1}</span>
                    <button
                      onClick={() => remove(url)}
                      disabled={busy}
                      className="absolute right-1 top-1 hidden rounded p-1 group-hover:block"
                      style={{ background: "var(--panel)", color: "var(--danger)" }}
                      title="Remover"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => e.target.files && uploadFiles(e.target.files)}
          />
          <div
            onClick={() => !busy && fileRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              if (e.dataTransfer.files?.length) uploadFiles(e.dataTransfer.files);
            }}
            className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-control border-2 border-dashed px-4 py-5 text-center transition-colors"
            style={
              dragging
                ? { borderColor: "var(--ok)", background: "color-mix(in srgb, var(--ok) 10%, transparent)" }
                : { borderColor: "var(--line)" }
            }
          >
            {busy ? <Loader2 size={18} className="animate-spin" style={{ color: "var(--muted)" }} /> : <ImageUp size={18} style={{ color: "var(--muted)" }} />}
            <span className="text-sm font-medium" style={{ color: "var(--ink)" }}>Arraste as fotos aqui ou clique para escolher (várias de uma vez)</span>
            <span className="text-xs" style={{ color: "var(--muted)" }}>PNG, JPG ou WEBP</span>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-xs" style={{ color: "var(--muted)" }}>ou cole um link (Drive, etc.):</span>
            <input
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") addUrl();
              }}
              placeholder="https://..."
              className="h-9 min-w-0 flex-1 rounded-control border px-2 text-sm focus:outline-none"
              style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
            />
            <Button variant="secondary" onClick={addUrl} disabled={busy || !url.trim()}>Salvar link</Button>
          </div>
          {error && <p className="mt-2 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
        </div>
      )}
    </Panel>
  );

  return body;
}
