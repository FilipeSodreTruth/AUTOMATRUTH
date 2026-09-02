"use client";

import { createContext, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Check } from "lucide-react";
import { useFilteredQueue } from "@/components/products/useFilteredQueue";

export type Stage = "anuncio" | "descricao" | "imagens";
export type StageStatus = { source: boolean; description: boolean; images: boolean };
type Tab = { key: Stage; label: string; done: boolean };

// A ETAPA ativa da revisao virou estado compartilhado porque a barra de abas
// subiu pra barra do topo (pedido do dono, 2026-09-01) enquanto os paineis
// continuam na coluna da direita. Sao dois pontos distantes da arvore lendo e
// escrevendo o mesmo valor - contexto e o caminho direto; passar callback pela
// pagina (server component) nao daria.
const Ctx = createContext<{
  stage: Stage;
  setStage: (s: Stage) => void;
  tabs: Tab[];
} | null>(null);

export function useProductStage() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useProductStage exige <ProductStageProvider> acima na arvore.");
  return ctx;
}

// Nao dispara atalho global enquanto o usuario digita.
function isTypingTarget(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

export function ProductStageProvider({
  defaultStage,
  status,
  baseOnly,
  prevHref,
  nextHref,
  projectId,
  productId,
  children
}: {
  defaultStage: Stage;
  status: StageStatus;
  baseOnly?: boolean;
  prevHref?: string | null;
  nextHref?: string | null;
  projectId?: string | null;
  productId?: string;
  children: React.ReactNode;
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
  const anterior = fila.prevId;
  const proximo = fila.nextId;

  const tabs: Tab[] = [
    { key: "anuncio", label: "Anúncio", done: status.source },
    { key: "descricao", label: "Descrição", done: status.description },
    ...(baseOnly ? [] : [{ key: "imagens" as const, label: "Imagens", done: status.images }])
  ];

  // Atalhos globais da revisao. Com QUALQUER dialog aberto, nenhum atalho vale -
  // navegar com um modal de edicao aberto perderia texto nao salvo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      if (document.querySelector('[role="dialog"]')) return;
      if (e.key === "1" || e.key === "2" || e.key === "3") {
        const i = Number(e.key) - 1;
        if (i < tabs.length) setStage(tabs[i].key);
        return;
      }
      // A: aprovar o texto da aba ativa (botao marcado com data-hotkey).
      if (e.key === "a" || e.key === "A") {
        const alvo = document.getElementById(`painel-${stage}`)?.querySelector<HTMLElement>('[data-hotkey="aprovar"]');
        if (alvo && alvo.offsetParent !== null && !alvo.hasAttribute("disabled")) alvo.click();
        return;
      }
      // Setas com foco dentro da tablist pertencem ao padrao ARIA (ver ProductStageTabs).
      if ((e.target as HTMLElement | null)?.closest?.('[role="tablist"]')) return;
      if (e.key === "ArrowLeft" && anterior) router.push(`/products/${anterior}`);
      if (e.key === "ArrowRight" && proximo) router.push(`/products/${proximo}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [anterior, proximo, router, stage, tabs.length]);

  return <Ctx.Provider value={{ stage, setStage, tabs }}>{children}</Ctx.Provider>;
}

// So a BARRA DE ABAS. Mora na barra do topo, longe dos paineis que ela controla.
export function ProductStageTabs() {
  const { stage, setStage, tabs } = useProductStage();
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Padrao ARIA tablist: setas circulam as abas quando o foco esta nelas.
  const onTablistKey = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const i = tabs.findIndex((t) => t.key === stage);
    const alvo = e.key === "ArrowRight" ? tabs[(i + 1) % tabs.length] : tabs[(i + tabs.length - 1) % tabs.length];
    setStage(alvo.key);
    tabRefs.current[alvo.key]?.focus();
  };

  return (
    <div role="tablist" aria-label="Etapas da revisão" className="flex flex-wrap gap-1.5" onKeyDown={onTablistKey}>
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
            className="focus-ring inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition-colors"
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
  );
}
