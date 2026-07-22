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
  question,
  anuncio,
  descricao,
  imagens
}: {
  summary?: React.ReactNode;
  defaultStage: Stage;
  status: { source: boolean; description: boolean; images: boolean };
  question?: Partial<Record<Stage, string>>;
  anuncio: React.ReactNode;
  descricao: React.ReactNode;
  imagens: React.ReactNode;
}) {
  const [stage, setStage] = useState<Stage>(defaultStage);

  const tabs: Array<{ key: Stage; label: string; done: boolean }> = [
    { key: "anuncio", label: "Anúncio", done: status.source },
    { key: "descricao", label: "Descrição", done: status.description },
    { key: "imagens", label: "Imagens", done: status.images }
  ];

  return (
    <div className="space-y-4">
      {summary && (
        <div
          className="rounded-[14px] border p-4"
          style={{ borderColor: "color-mix(in srgb, var(--ok) 35%, transparent)", background: "color-mix(in srgb, var(--ok) 8%, var(--panel))" }}
        >
          {summary}
        </div>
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
              className="inline-flex items-center gap-2 rounded-[10px] border px-4 py-2 text-sm font-medium transition-colors"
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
      <div className={cn("space-y-6", stage !== "anuncio" && "hidden")}>{anuncio}</div>
      <div className={cn("space-y-6", stage !== "descricao" && "hidden")}>{descricao}</div>
      <div className={cn("space-y-6", stage !== "imagens" && "hidden")}>{imagens}</div>
    </div>
  );
}
