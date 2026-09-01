"use client";

import React, { useRef, useState } from "react";
import { Check, Images } from "lucide-react";
import { Panel } from "@/components/hud";
import { computeRangeIds } from "@/components/useShiftClickRange";
import { imageThumb } from "@/lib/image-thumb";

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
  const lastClickedRef = useRef<string | null>(null);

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

  function toggle(url: string, event: React.MouseEvent) {
    const checked = !selected.includes(url);
    const ids = event.shiftKey ? computeRangeIds(lastClickedRef.current, url, photos) : [url];
    lastClickedRef.current = url;
    let next: string[];
    if (checked) {
      next = photos.filter((u) => selected.includes(u) || ids.includes(u)); // mantem a ordem original
    } else {
      const remaining = selected.filter((u) => !ids.includes(u));
      if (remaining.length === 0) return; // mantem ao menos 1 foto - nao aplica o intervalo se zerar tudo
      next = remaining;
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
    <Panel variant="flat" className="p-5">
      <div className="mb-1 flex items-center gap-2">
        <Images size={18} style={{ color: "var(--muted)" }} />
        <h2 className="text-base font-semibold" style={{ color: "var(--ink)" }}>Fotos de referência para a IA</h2>
      </div>
      <p className="mb-3 text-sm" style={{ color: "var(--muted)" }}>
        Escolha quais fotos do anúncio a IA usa de referência para gerar as imagens. Clique para marcar/desmarcar.
      </p>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-5">
        {photos.map((url) => {
          const isSelected = selected.includes(url);
          return (
            <button
              type="button"
              key={url}
              onClick={(event) => toggle(url, event)}
              title={isSelected ? "Selecionada (clique para remover)" : "Clique para usar de referencia"}
              className="group relative aspect-square overflow-hidden rounded-full border-2 transition-colors"
              style={isSelected ? { borderColor: "var(--ok)" } : { borderColor: "var(--line)", opacity: 0.5 }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={imageThumb(url, 256)} alt="" className="h-full w-full bg-[color:var(--panel)] object-contain" />
              {isSelected && (
                <span
                  className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full shadow"
                  style={{ background: "var(--panel)", color: "var(--ok)" }}
                >
                  <Check size={13} />
                </span>
              )}
            </button>
          );
        })}
      </div>

      <div className="mt-3 flex items-center gap-3 text-xs">
        <span style={{ color: "var(--muted)" }}>
          {selected.length} de {photos.length} foto(s) selecionada(s){allSelected ? " (todas)" : ""}
        </span>
        {!allSelected && (
          <button type="button" onClick={selectAll} className="font-medium hover:underline" style={{ color: "var(--info)" }}>
            Selecionar todas
          </button>
        )}
        {status === "saving" && <span style={{ color: "var(--muted)" }}>salvando…</span>}
        {status === "saved" && <span style={{ color: "var(--ok)" }}>selecao salva</span>}
        {status === "error" && <span style={{ color: "var(--danger)" }}>erro ao salvar</span>}
      </div>
    </Panel>
  );
}
