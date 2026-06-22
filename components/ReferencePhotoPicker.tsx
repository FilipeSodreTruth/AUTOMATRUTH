"use client";

import { useState } from "react";
import { Check, Images } from "lucide-react";
import { Card } from "@/components/ui";

// Seletor das fotos do anuncio que vao para a IA como referencia (antes de gerar
// as imagens). Por padrao todas estao selecionadas; o usuario desmarca as que nao
// quer enviar. Salva em ProductReview.referencePhotoUrls (subconjunto = selecao;
// vazio = todas). Mudar a selecao invalida o brief do diretor (regera com as novas
// fotos). So aparece quando o anuncio tem mais de uma foto.
export function ReferencePhotoPicker({
  productId,
  photos,
  initialSelected
}: {
  productId: string;
  photos: string[];
  initialSelected: string[];
}) {
  const [selected, setSelected] = useState<string[]>(() => {
    const subset = initialSelected.filter((url) => photos.includes(url));
    return subset.length ? subset : photos; // vazio = todas
  });
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");

  async function save(next: string[]) {
    setStatus("saving");
    try {
      // Todas selecionadas => limpa a selecao (= usar todas). Subconjunto => salva.
      const urls = next.length === photos.length ? [] : next;
      const res = await fetch(`/api/products/${productId}/reference-photos`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ urls })
      });
      if (!res.ok) throw new Error();
      setStatus("saved");
    } catch {
      setStatus("error");
    }
  }

  function toggle(url: string) {
    const isSelected = selected.includes(url);
    let next: string[];
    if (isSelected) {
      if (selected.length <= 1) return; // mantem ao menos 1 foto
      next = selected.filter((u) => u !== url);
    } else {
      next = photos.filter((u) => selected.includes(u) || u === url); // mantem a ordem original
    }
    setSelected(next);
    save(next);
  }

  function selectAll() {
    setSelected(photos);
    save(photos);
  }

  const allSelected = selected.length === photos.length;

  return (
    <Card className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <Images size={18} className="text-slate-500" />
        <h2 className="text-base font-semibold">Fotos de referencia para a IA</h2>
      </div>
      <p className="mb-3 text-sm text-slate-600">
        Escolha quais fotos do anuncio a IA usa de referencia para gerar as imagens. Clique para marcar/desmarcar.
      </p>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
        {photos.map((url) => {
          const isSelected = selected.includes(url);
          return (
            <button
              type="button"
              key={url}
              onClick={() => toggle(url)}
              title={isSelected ? "Selecionada (clique para remover)" : "Clique para usar de referencia"}
              className={`group relative aspect-square overflow-hidden rounded-md border-2 transition-colors ${
                isSelected ? "border-emerald-500" : "border-slate-200 opacity-50 hover:opacity-90"
              }`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={url} alt="" className="h-full w-full object-contain bg-white" />
              {isSelected && (
                <span className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-white shadow">
                  <Check size={13} />
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex items-center gap-3 text-xs">
        <span className="text-slate-600">
          {selected.length} de {photos.length} foto(s) selecionada(s){allSelected ? " (todas)" : ""}
        </span>
        {!allSelected && (
          <button type="button" onClick={selectAll} className="font-medium text-blue-700 hover:underline">
            Selecionar todas
          </button>
        )}
        {status === "saving" && <span className="text-slate-400">salvando…</span>}
        {status === "saved" && <span className="text-emerald-600">selecao salva</span>}
        {status === "error" && <span className="text-red-600">erro ao salvar</span>}
      </div>
    </Card>
  );
}
