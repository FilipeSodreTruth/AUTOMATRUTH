"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronDown, ChevronLeft, ChevronRight, ImageUp, Loader2, Trash2 } from "lucide-react";
import { Button, Card } from "@/components/ui";

// "Ja tenho minhas fotos": sobe as fotos proprias do produto. Quando ha fotos
// aqui, a IA NAO gera imagens e o export Bling usa estas direto. Fica compacto
// (colapsado) quando vazio, para nao poluir a pagina.
export function OwnImagesPanel({
  productId,
  initial,
  embedded = false,
  endpoint = "own-images",
  title,
  description
}: {
  productId: string;
  initial: string[];
  embedded?: boolean;
  endpoint?: string;
  title?: string;
  description?: React.ReactNode;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [images, setImages] = useState<string[]>(initial);
  const [open, setOpen] = useState(embedded || initial.length > 0);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  // Reordena: a ordem aqui e a ordem que vai pro Bling (1a foto = capa).
  async function move(index: number, dir: -1 | 1) {
    const j = index + dir;
    if (j < 0 || j >= images.length) return;
    const next = [...images];
    [next[index], next[j]] = [next[j], next[index]];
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
      setImages(images); // desfaz
      setError(e instanceof Error ? e.message : "Falha ao reordenar.");
    } finally {
      setBusy(false);
    }
  }

  const body = (
    <Card className="p-5">
      {!embedded && (
        <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-2 text-left">
          <ImageUp size={18} className="text-slate-500" />
          <h2 className="mr-auto text-base font-semibold">{title ?? "Já tenho minhas fotos"} {images.length > 0 ? `(${images.length})` : "(pular IA)"}</h2>
          <ChevronDown size={18} className={`text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
      )}

      {open && (
        <div className={embedded ? "" : "mt-3"}>
          <p className="mb-3 text-sm text-slate-600">
            {description ?? (
              <>
                Suba as fotos finais do produto (4 ou mais). Com fotos aqui, a <strong>IA não gera imagens</strong> para este produto e
                elas vão <strong>direto pro Bling</strong> no envio via API.
              </>
            )}
          </p>

          {images.length > 0 && (
            <>
              <p className="mb-1.5 text-xs text-slate-500">
                A <strong>1ª foto é a capa</strong>. Use as setas para reordenar — esta é a ordem que vai pro Bling.
              </p>
              <div className="mb-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
                {images.map((url, index) => (
                  <div key={url} className="group relative aspect-square overflow-hidden rounded-md border border-slate-200 bg-slate-50">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={url} alt="" className="h-full w-full object-contain" />
                    {index === 0 && (
                      <span className="absolute left-1 top-1 rounded bg-emerald-600/90 px-1 py-0.5 text-[9px] font-bold text-white">CAPA</span>
                    )}
                    <button
                      onClick={() => remove(url)}
                      disabled={busy}
                      className="absolute right-1 top-1 hidden rounded bg-red-600/90 p-1 text-white group-hover:block"
                      title="Remover"
                    >
                      <Trash2 size={12} />
                    </button>
                    <div className="absolute inset-x-0 bottom-0 flex items-center justify-between bg-black/45 px-1 py-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                      <button onClick={() => move(index, -1)} disabled={busy || index === 0} className="text-white disabled:opacity-30" title="Mover para tras">
                        <ChevronLeft size={14} />
                      </button>
                      <span className="text-[10px] font-semibold text-white">{index + 1}</span>
                      <button onClick={() => move(index, 1)} disabled={busy || index === images.length - 1} className="text-white disabled:opacity-30" title="Mover para frente">
                        <ChevronRight size={14} />
                      </button>
                    </div>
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
            className={`flex cursor-pointer flex-col items-center justify-center gap-1 rounded-md border-2 border-dashed px-4 py-5 text-center transition-colors ${
              dragging ? "border-emerald-400 bg-emerald-50" : "border-slate-300 hover:border-slate-400 hover:bg-slate-50"
            }`}
          >
            {busy ? <Loader2 size={18} className="animate-spin text-slate-500" /> : <ImageUp size={18} className="text-slate-500" />}
            <span className="text-sm font-medium text-slate-700">Arraste as fotos aqui ou clique para escolher (várias de uma vez)</span>
            <span className="text-xs text-slate-400">PNG, JPG ou WEBP</span>
          </div>
          {error && <p className="mt-2 text-sm font-medium text-red-600">{error}</p>}
        </div>
      )}
    </Card>
  );

  return body;
}
