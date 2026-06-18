"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ImageUp, Loader2, Trash2 } from "lucide-react";
import { Button, Card, Input } from "@/components/ui";

// Foto de referencia manual para produto SEM anuncio do ML: upload de arquivo ou
// link de foto. Com ela, o robo de imagens consegue gerar as 4 fotos mesmo sem
// anuncio vinculado.
export function ProductReferencePhotoPanel({ productId, initialUrl }: { productId: string; initialUrl: string | null }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<string | null>(initialUrl);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
    <Card className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <ImageUp size={18} className="text-slate-500" />
        <h2 className="text-base font-semibold">Foto de referencia (produto sem anuncio)</h2>
      </div>
      <p className="mb-3 text-sm text-slate-600">
        Este produto nao tem anuncio do ML vinculado. Envie uma foto (ou cole um link de foto) para o robo conseguir gerar as 4 imagens.
      </p>

      {photo && (
        <div className="mb-3 flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={photo} alt="referencia" className="h-20 w-20 rounded-md border border-slate-200 object-contain" />
          <button onClick={remove} disabled={busy} className="inline-flex items-center gap-1 text-xs font-medium text-red-600 hover:underline">
            <Trash2 size={13} /> Remover
          </button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => e.target.files?.[0] && uploadFile(e.target.files[0])}
        />
        <Button onClick={() => fileRef.current?.click()} disabled={busy}>
          {busy ? <Loader2 size={15} className="animate-spin" /> : <ImageUp size={15} />} Enviar foto
        </Button>
        <span className="text-xs text-slate-400">ou</span>
        <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Cole um link de foto (https://...)" className="h-10 max-w-xs flex-1" />
        <Button variant="secondary" onClick={saveUrl} disabled={busy || !url.trim()}>Salvar link</Button>
      </div>
      {error && <p className="mt-2 text-sm font-medium text-red-600">{error}</p>}
      {photo && <p className="mt-2 text-xs text-emerald-600">Foto definida. O robo vai gerar as imagens na proxima rodada (precisa ter descricao gerada).</p>}
    </Card>
  );
}
