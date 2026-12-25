"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2, X } from "lucide-react";
import { useDialogA11y } from "@/components/useDialogA11y";
import { imageThumb } from "@/lib/image-thumb";

// Lightbox GLOBAL: clicar numa foto (ou num link que aponte para uma imagem)
// abre ampliado aqui mesmo (X no canto ou Esc pra fechar), sem trocar de aba.
// Fica montado uma vez no AppShell e nao em cada card - vale pra toda foto do app.
// Links de "Baixar" (com atributo download ou rota de API) seguem como estavam.
//
// Galeria: qualquer container com data-lightbox-group vira um conjunto - as setas
// da tela e as do teclado andam entre as fotos DAQUELE container. Isso tambem
// resolve as fotos que ficam sob um wrapper arrastavel (img com
// pointer-events-none): o clique cai na celula, e a foto dela e que amplia.
const IMAGE_HREF = /\.(png|jpe?g|webp|gif|avif|bmp|svg)(\?|#|$)/i;

// A foto na tela e MINIATURA (passa por /_next/image, ver lib/image-thumb.ts).
// O lightbox e onde a foto e de fato revisada, entao ele tem que abrir o
// ORIGINAL: quando a img esta dentro de um link para a foto, o href e a fonte
// da verdade; o src da img e so a versao pequena. Sem isto o operador
// aprovaria/rejeitaria olhando uma imagem de 48px reamostrada.
function srcOf(img: HTMLImageElement) {
  const anchor = img.closest("a");
  const href = anchor?.getAttribute("href") || "";
  if (href && IMAGE_HREF.test(href) && !anchor?.hasAttribute("download")) return anchor!.href;
  let source = img.dataset.lightboxSrc || img.currentSrc || img.src;
  // Miniaturas sem <a> (fotos arrastáveis) também precisam abrir o original.
  // Repassar /_next/image ao imageThumb gera um proxy aninhado sem imagem.
  for (let depth = 0; depth < 3; depth++) {
    try {
      const parsed = new URL(source, window.location.href);
      const original = parsed.pathname === "/_next/image" ? parsed.searchParams.get("url") : null;
      if (!original) break;
      source = original;
    } catch { break; }
  }
  return source;
}

export function ImageLightbox() {
  const [list, setList] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [carregada, setCarregada] = useState(false);
  const open = list.length > 0;
  const close = useCallback(() => setList([]), []);
  const boxRef = useDialogA11y(open, close);

  const go = useCallback((step: number) => {
    setIndex((current) => (list.length ? (current + step + list.length) % list.length : 0));
  }, [list.length]);

  useEffect(() => {
    function show(src: string, from: Element | null) {
      const group = from?.closest("[data-lightbox-group]");
      const urls = group
        ? Array.from(group.querySelectorAll("img")).map(srcOf).filter(Boolean)
        : [];
      const position = urls.indexOf(src);
      if (urls.length > 1 && position >= 0) {
        setList(urls);
        setIndex(position);
        return;
      }
      setList([src]);
      setIndex(0);
    }

    function onClick(event: MouseEvent) {
      // Ctrl/Cmd/Shift-clique continua abrindo em nova aba, como o usuario espera.
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, option, button, label, [role='button'], [role='textbox'], [role='combobox'], [contenteditable]:not([contenteditable='false']), [data-lightbox-ignore]")) return;
      const anchor = target?.closest?.("a");
      if (anchor instanceof HTMLAnchorElement) {
        if (anchor.hasAttribute("download") || !IMAGE_HREF.test(anchor.getAttribute("href") || "")) return;
        event.preventDefault();
        const inner = anchor.querySelector("img");
        show(inner ? srcOf(inner) : anchor.href, anchor);
        return;
      }
      // Clique na propria foto tambem amplia - menos quando ela esta dentro de
      // algo clicavel (botao, label), onde a acao do controle e que vale.
      if (target instanceof HTMLImageElement && srcOf(target)) {
        show(srcOf(target), target);
        return;
      }
      // Celula de galeria cuja foto nao recebe clique (wrapper arrastavel).
      const cell = target?.closest?.("[data-lightbox-group] > *");
      if (!cell?.matches("[draggable='true'], [data-lightbox-trigger]")) return;
      const img = cell?.querySelector("img");
      if (img instanceof HTMLImageElement && srcOf(img)) show(srcOf(img), img);
    }
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);

  useEffect(() => {
    if (!open || list.length < 2) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "ArrowRight") go(1);
      else if (event.key === "ArrowLeft") go(-1);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, list.length, go]);

  // A foto ampliada e o ORIGINAL (1,5 MB numa arte gerada), entao passar de foto
  // tem download no meio. Sem isto o <img> continuava pintando a foto ANTERIOR
  // enquanto a nova baixava - o contador ja dizia 3/4 e a tela mostrava a 2.
  const atual = list[index] ?? "";
  useEffect(() => { setCarregada(false); }, [atual]);

  // Pre-carrega a de tras e a da frente enquanto a pessoa olha a atual: quando
  // ela passa, o navegador ja tem o arquivo. Mesmo truque do prefetch do
  // Anterior/Proximo - nao fica mais rapido, fica mais cedo.
  useEffect(() => {
    if (!open || list.length < 2) return;
    for (const passo of [1, -1]) {
      const vizinha = list[(index + passo + list.length) % list.length];
      if (vizinha) { const img = new window.Image(); img.src = vizinha; }
    }
  }, [open, index, list]);

  if (!open) return null;

  const many = list.length > 1;
  const arrowStyle = { borderColor: "var(--line)", background: "var(--panel)", color: "var(--ink)" };

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center p-4"
      style={{ background: "var(--overlay)" }}
      role="dialog"
      aria-modal="true"
      aria-label="Foto ampliada"
      onClick={close}
    >
      <div ref={boxRef} className="relative" onClick={(event) => event.stopPropagation()}>
        {/* Duas camadas: embaixo uma versao LEVE (aparece antes e ja mostra a foto
            CERTA); em cima o original, revelado so quando termina de carregar.
            Enquanto isso, o aviso de carregando.

            A de baixo e quem define o TAMANHO do lightbox (a de cima e absoluta),
            entao ela precisa ter a mesma dimensao do original - `max-h`/`max-w` so
            limitam, nao esticam. Com w=384 a foto ampliada encolhia para 384px.
            w=1200 bate com a arte gerada (1200x1200) e o /_next/image nao aumenta
            alem do tamanho da fonte, entao foto menor continua no tamanho dela.
            ORDEM IMPORTA: este bloco vem ANTES dos botoes no JSX de proposito. A
            div e posicionada (relative), e elemento posicionado pinta ACIMA do que
            vem antes dele no DOM - com o bloco depois, a foto cobria as setas e o
            clique de "proxima foto" morria. Antes nao acontecia porque a <img> era
            estatica, e estatico sempre fica abaixo de posicionado. */}
        <div className="relative">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={imageThumb(atual, 1200)} alt="" aria-hidden className="max-h-[88vh] max-w-[92vw] rounded-card object-contain" style={{ background: "var(--panel)" }} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            key={atual}
            src={atual}
            alt=""
            onLoad={() => setCarregada(true)}
            onError={() => setCarregada(true)}
            className="pointer-events-none absolute inset-0 h-full w-full rounded-card object-contain transition-opacity duration-150"
            style={{ opacity: carregada ? 1 : 0 }}
          />
          {!carregada && (
            <span
              className="pointer-events-none absolute bottom-2 right-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium"
              style={arrowStyle}
            >
              <Loader2 size={13} className="animate-spin" /> carregando
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={close}
          aria-label="Fechar foto (Esc)"
          title="Fechar (Esc)"
          className="focus-ring absolute right-2 top-2 inline-flex h-9 w-9 items-center justify-center rounded-full border"
          style={arrowStyle}
        >
          <X size={18} />
        </button>
        {many && (
          <>
            <button
              type="button"
              onClick={() => go(-1)}
              aria-label="Foto anterior (seta esquerda)"
              title="Anterior (←)"
              className="focus-ring absolute left-2 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border"
              style={arrowStyle}
            >
              <ChevronLeft size={20} />
            </button>
            <button
              type="button"
              onClick={() => go(1)}
              aria-label="Próxima foto (seta direita)"
              title="Próxima (→)"
              className="focus-ring absolute right-2 top-1/2 inline-flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border"
              style={arrowStyle}
            >
              <ChevronRight size={20} />
            </button>
            <span
              className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full border px-2.5 py-1 text-xs font-semibold tabular-nums"
              style={arrowStyle}
            >
              {index + 1}/{list.length}
            </span>
          </>
        )}
      </div>
    </div>
  );
}
