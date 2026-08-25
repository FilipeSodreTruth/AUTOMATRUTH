"use client";

import { useEffect, useState } from "react";
import { X } from "lucide-react";
import { useDialogA11y } from "@/components/useDialogA11y";

// Lightbox GLOBAL: clicar numa foto (ou num link que aponte para uma imagem)
// abre ampliado aqui mesmo (X no canto ou Esc pra fechar), sem trocar de aba.
// Fica montado uma vez no AppShell e nao em cada card - vale pra toda foto do app.
// Links de "Baixar" (com atributo download ou rota de API) seguem como estavam.
const IMAGE_HREF = /\.(png|jpe?g|webp|gif|avif|bmp|svg)(\?|#|$)/i;

export function ImageLightbox() {
  const [src, setSrc] = useState<string | null>(null);
  const boxRef = useDialogA11y(Boolean(src), () => setSrc(null));

  useEffect(() => {
    function onClick(event: MouseEvent) {
      // Ctrl/Cmd/Shift-clique continua abrindo em nova aba, como o usuario espera.
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      const anchor = target?.closest?.("a");
      if (anchor instanceof HTMLAnchorElement) {
        if (anchor.hasAttribute("download") || !IMAGE_HREF.test(anchor.getAttribute("href") || "")) return;
        event.preventDefault();
        setSrc(anchor.href);
        return;
      }
      // Clique na propria foto tambem amplia - menos quando ela esta dentro de
      // algo clicavel (botao, label), onde a acao do controle e que vale.
      if (!(target instanceof HTMLImageElement) || !target.currentSrc) return;
      if (target.closest("button, label, [role='button']")) return;
      setSrc(target.currentSrc);
    }
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  if (!src) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      style={{ background: "var(--overlay)" }}
      role="dialog"
      aria-modal="true"
      aria-label="Foto ampliada"
      onClick={() => setSrc(null)}
    >
      <div ref={boxRef} className="relative" onClick={(event) => event.stopPropagation()}>
        <button
          type="button"
          onClick={() => setSrc(null)}
          aria-label="Fechar foto (Esc)"
          title="Fechar (Esc)"
          className="focus-ring absolute right-2 top-2 inline-flex h-9 w-9 items-center justify-center rounded-full border"
          style={{ borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" }}
        >
          <X size={18} />
        </button>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt="" className="max-h-[88vh] max-w-[92vw] rounded-card object-contain" style={{ background: "var(--panel)" }} />
      </div>
    </div>
  );
}
