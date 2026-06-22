"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

type Stage = "anuncio" | "descricao" | "imagens";

// Area principal da pagina do produto em ABAS (fluxo: anuncio -> descricao ->
// imagens). Mostra so a etapa ativa; as inativas ficam montadas e escondidas via
// CSS (`hidden`) para preservar o poll da galeria e qualquer texto nao salvo.
// O resumo da fonte (faixa verde) fica sempre visivel acima das abas.
export function ProductReviewTabs({
  summary,
  defaultStage,
  status,
  anuncio,
  descricao,
  imagens
}: {
  summary?: React.ReactNode;
  defaultStage: Stage;
  status: { source: boolean; description: boolean; images: boolean };
  anuncio: React.ReactNode;
  descricao: React.ReactNode;
  imagens: React.ReactNode;
}) {
  const [stage, setStage] = useState<Stage>(defaultStage);

  const tabs: Array<{ key: Stage; label: string; done: boolean }> = [
    { key: "anuncio", label: "Anuncio", done: status.source },
    { key: "descricao", label: "Descricao", done: status.description },
    { key: "imagens", label: "Imagens", done: status.images }
  ];

  return (
    <div className="space-y-4">
      {summary && (
        <div className="rounded-[14px] border-2 border-emerald-300 bg-emerald-50/60 p-4">{summary}</div>
      )}

      {/* Barra de abas */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((tab, index) => {
          const active = stage === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStage(tab.key)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "inline-flex items-center gap-2 rounded-[10px] border px-4 py-2 text-sm font-medium transition-colors",
                active
                  ? "border-slate-900 bg-slate-900 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              )}
            >
              <span
                className={cn(
                  "flex h-5 w-5 items-center justify-center rounded-full text-xs font-bold",
                  active ? "bg-white text-slate-900" : tab.done ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-600"
                )}
              >
                {tab.done && !active ? <Check size={12} /> : index + 1}
              </span>
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Conteudo das abas: tudo montado, inativo escondido via CSS. */}
      <div className={cn("space-y-6", stage !== "anuncio" && "hidden")}>{anuncio}</div>
      <div className={cn("space-y-6", stage !== "descricao" && "hidden")}>{descricao}</div>
      <div className={cn("space-y-6", stage !== "imagens" && "hidden")}>{imagens}</div>
    </div>
  );
}
