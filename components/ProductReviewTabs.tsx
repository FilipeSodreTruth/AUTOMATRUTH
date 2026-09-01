"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useFilteredQueue } from "@/components/products/useFilteredQueue";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

type Stage = "anuncio" | "descricao" | "imagens";
const STAGES: Stage[] = ["anuncio", "descricao", "imagens"];

// Nao dispara atalho global enquanto o usuario digita.
function isTypingTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

// Area principal da pagina do produto em ABAS (fluxo: anuncio -> descricao ->
// imagens). Mostra so a etapa ativa; as inativas ficam montadas e escondidas via
// CSS (`hidden`) para preservar o poll da galeria e qualquer texto nao salvo.
// O resumo da fonte (faixa verde) fica sempre visivel acima das abas.
// Atalhos globais: 1/2/3 trocam de aba; setas esquerda/direita navegam entre
// produtos. Com foco na barra de abas, as setas seguem o padrao ARIA de tablist
// (mudam a aba), nao a navegacao.
//
// As setas usam a MESMA fila dos botoes Anterior/Proximo (useFilteredQueue): se
// o teclado andasse pela fila do projeto e o botao pela filtrada, o operador
// pararia em produtos diferentes conforme o que usasse. prevHref/nextHref viram
// o fallback pra quando o produto nao esta na fila filtrada.
export function ProductReviewTabs({
  summary,
  defaultStage,
  prevHref,
  nextHref,
  projectId,
  productId,
  status,
  question,
  baseOnly,
  anuncio,
  descricao,
  imagens
}: {
  summary?: React.ReactNode;
  defaultStage: Stage;
  prevHref?: string | null;
  nextHref?: string | null;
  projectId?: string | null;
  productId?: string;
  status: { source: boolean; description: boolean; images: boolean };
  question?: Partial<Record<Stage, string>>;
  baseOnly?: boolean;
  anuncio: React.ReactNode;
  descricao: React.ReactNode;
  imagens: React.ReactNode;
}) {
  const [stage, setStage] = useState<Stage>(defaultStage);
  const router = useRouter();
  const fila = useFilteredQueue(projectId, productId ?? "", {
    prevId: prevHref ? prevHref.replace("/products/", "") : null,
    nextId: nextHref ? nextHref.replace("/products/", "") : null,
    posicao: 0,
    total: 0,
    filtrada: false
  });
  const irPara = { anterior: fila.prevId, proximo: fila.nextId };
  const tablistRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Record<Stage, HTMLButtonElement | null>>({ anuncio: null, descricao: null, imagens: null });

  const tabs: Array<{ key: Stage; label: string; done: boolean }> = [
    { key: "anuncio", label: "Anúncio", done: status.source },
    { key: "descricao", label: "Descrição", done: status.description },
    ...(baseOnly ? [] : [{ key: "imagens" as const, label: "Imagens", done: status.images }])
  ];

  // Atalhos globais da revisao. Com QUALQUER dialog aberto, nenhum atalho vale —
  // navegar com um modal de edicao aberto perderia texto nao salvo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === "1" || e.key === "2" || e.key === "3") {
        const tabIndex = Number(e.key) - 1;
        if (tabIndex < tabs.length) {
          setStage(tabs[tabIndex].key);
        }
        return;
      }
      // A: aprovar o texto da aba ativa (botao marcado com data-hotkey).
      if (e.key === "a" || e.key === "A") {
        const alvo = document
          .getElementById(`painel-${stage}`)
          ?.querySelector<HTMLElement>('[data-hotkey="aprovar"]');
        if (alvo && alvo.offsetParent !== null && !alvo.hasAttribute("disabled")) alvo.click();
        return;
      }
      // Setas com foco dentro da tablist pertencem ao padrao ARIA (abaixo).
      if (tablistRef.current?.contains(e.target as Node)) return;
      if (e.key === "ArrowLeft" && irPara.anterior) router.push(`/products/${irPara.anterior}`);
      if (e.key === "ArrowRight" && irPara.proximo) router.push(`/products/${irPara.proximo}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [irPara.anterior, irPara.proximo, router, stage]);

  // Padrao ARIA tablist: setas circulam as abas quando o foco esta nelas.
  const onTablistKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const i = tabs.findIndex(t => t.key === stage);
    const next = e.key === "ArrowRight" ? tabs[(i + 1) % tabs.length] : tabs[(i + tabs.length - 1) % tabs.length];
    setStage(next.key);
    tabRefs.current[next.key]?.focus();
  };

  return (
    <div className="space-y-4">
      {summary && (
        <div
          className="rounded-card border p-4"
          style={{ borderColor: "color-mix(in srgb, var(--ok) 35%, transparent)", background: "color-mix(in srgb, var(--ok) 8%, var(--panel))" }}
        >
          {summary}
        </div>
      )}

      {/* Barra de abas */}
      <div ref={tablistRef} role="tablist" aria-label="Etapas da revisão" className="flex flex-wrap gap-2" onKeyDown={onTablistKey}>
        {tabs.map((tab, index) => {
          const active = stage === tab.key;
          return (
            <button
              key={tab.key}
              ref={(el) => { tabRefs.current[tab.key] = el; }}
              type="button"
              role="tab"
              id={`tab-${tab.key}`}
              aria-selected={active}
              aria-controls={`painel-${tab.key}`}
              tabIndex={active ? 0 : -1}
              onClick={() => setStage(tab.key)}
              title={`Atalho: tecla ${index + 1}`}
              className="focus-ring inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-medium transition-colors"
              style={
                active
                  ? { borderColor: "var(--neon)", background: "var(--neon)", color: "var(--accent-ink)" }
                  : { borderColor: "var(--line)", background: "var(--panel)", color: "var(--muted)" }
              }
            >
              <span
                className="flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold"
                style={
                  active
                    ? { background: "var(--accent-ink)", color: "var(--accent)" }
                    : tab.done
                      ? { background: "color-mix(in srgb, var(--ok) 20%, transparent)", color: "var(--ok)" }
                      : { background: "color-mix(in srgb, var(--line) 70%, transparent)", color: "var(--muted)" }
                }
              >
                {tab.done && !active ? <Check size={12} /> : index + 1}
              </span>
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Pergunta clara da aba ativa (acima do conteudo). */}
      {question?.[stage] && (
        <h2 className="text-lg font-semibold" style={{ color: "var(--ink)" }}>{question[stage]}</h2>
      )}

      {/* Conteudo das abas: tudo montado, inativo escondido via CSS. */}
      <div role="tabpanel" id="painel-anuncio" aria-labelledby="tab-anuncio" className={cn("space-y-6", stage !== "anuncio" && "hidden")}>{anuncio}</div>
      <div role="tabpanel" id="painel-descricao" aria-labelledby="tab-descricao" className={cn("space-y-6", stage !== "descricao" && "hidden")}>{descricao}</div>
      {!baseOnly && <div role="tabpanel" id="painel-imagens" aria-labelledby="tab-imagens" className={cn("space-y-6", stage !== "imagens" && "hidden")}>{imagens}</div>}
    </div>
  );
}
