"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImageUp, Loader2, Trash2 } from "lucide-react";
import { Panel } from "@/components/hud";
import { Button, Input } from "@/components/ui";
import { imageThumb } from "@/lib/image-thumb";

// Foto de referencia manual para produto SEM anuncio do ML: upload de arquivo ou
// link de foto. Com ela, o robo de imagens consegue gerar as 4 fotos mesmo sem
// anuncio vinculado.
// forCopy = exibido na aba Descricao: a foto serve pra IA "ver" o produto e
// escrever melhor (e e reusada depois na geracao de imagens).
export function ProductReferencePhotoPanel({
  productId,
  initialUrl,
  forCopy = false
}: {
  productId: string;
  initialUrl: string | null;
  forCopy?: boolean;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(initialUrl);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith("image/")) uploadFile(file);
    else setError("Solte um arquivo de imagem.");
  }

  async function uploadFile(file: File) {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append("file", file);
      const res = await fetch(`/api/products/${productId}/reference-photo`, { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha no upload.");
      setPhoto(data.manualPhotoUrl);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha no upload.");
    } finally {
      setBusy(false);
    }
  }

  async function saveUrl() {
    if (!url.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/products/${productId}/reference-photo`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ url: url.trim() })
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) throw new Error(data.error || "Falha ao salvar o link.");
      setPhoto(data.manualPhotoUrl);
      setUrl("");
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao salvar o link.");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/products/${productId}/reference-photo`, { method: "DELETE" });
      if (!res.ok) throw new Error("Falha ao remover.");
      setPhoto(null);
      router.refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha ao remover.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Panel variant="flat" className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <ImageUp size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>
          {forCopy ? "Foto do produto" : "Foto de referencia (produto sem anuncio)"}
        </h2>
      </div>
      <p className="mb-3 text-sm" style={{ color: "var(--muted)" }}>
        {forCopy
          ? "Sem anuncio do ML vinculado. Envie uma foto (ou cole um link) para a IA VER o produto e escrever uma descricao melhor - principalmente quando o titulo e curto. A mesma foto e reusada depois na aba Imagens."
          : "Este produto nao tem anuncio do ML vinculado. Envie uma foto (ou cole um link de foto) para o robo conseguir gerar as 4 imagens."}
      </p>

      {photo && (
        <div className="mb-3 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageThumb(photo, 256)} alt="referência" className="h-20 w-20 rounded-control border object-contain" style={{ borderColor: "var(--line)" }} />
          <button onClick={remove} disabled={busy} className="inline-flex items-center gap-1 text-xs font-medium hover:underline" style={{ color: "var(--danger)" }}>
            <Trash2 size={13} /> Remover
          </button>
        </div>
      )}

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => e.target.files?.[0] && uploadFile(e.target.files[0])}
      />
      <div
        onClick={() => !busy && fileRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className="mb-2 flex cursor-pointer flex-col items-center justify-center gap-1 rounded-control border-2 border-dashed px-4 py-6 text-center transition-colors"
        style={
          dragging
            ? { borderColor: "var(--ok)", background: "color-mix(in srgb, var(--ok) 10%, transparent)" }
            : { borderColor: "var(--line)" }
        }
      >
        {busy ? <Loader2 size={18} className="animate-spin" style={{ color: "var(--muted)" }} /> : <ImageUp size={18} style={{ color: "var(--muted)" }} />}
        <span className="text-sm font-medium" style={{ color: "var(--ink)" }}>Arraste a foto aqui ou clique para escolher</span>
        <span className="text-xs" style={{ color: "var(--muted)" }}>PNG, JPG ou WEBP</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs" style={{ color: "var(--muted)" }}>ou cole um link:</span>
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." className="h-10 max-w-xs flex-1" />
        <Button variant="secondary" onClick={saveUrl} disabled={busy || !url.trim()}>Salvar link</Button>
      </div>
      {error && <p className="mt-2 text-sm font-medium" style={{ color: "var(--danger)" }}>{error}</p>}
      {photo && <p className="mt-2 text-xs" style={{ color: "var(--ok)" }}>Foto definida. O robo vai gerar as imagens na próxima rodada (precisa ter descrição gerada).</p>}
    </Panel>
  );
}
