"use client";

import { useProductStage } from "@/components/products/ProductStage";
import type { Stage } from "@/components/products/ProductStage";
import { cn } from "@/lib/utils";

// Os PAINEIS da revisao. A barra de abas e os atalhos saem daqui: as abas subiram
// pra barra do topo (ProductStageTabs) e a etapa ativa virou contexto
// (ProductStageProvider), porque agora quem controla e quem exibe estao em pontos
// distantes da arvore.
//
// As abas escondem com CSS e NUNCA desmontam: componente com poll (galeria de
// imagens, 30s) ou estado nao salvo (ProductAiPanel, ManualMlLinkPanel) quebra ou
// perde dado se desmontado. Ver CLAUDE.md, Armadilhas.
export function ProductReviewTabs({
  summary,
  question,
  baseOnly,
  anuncio,
  descricao,
  imagens
}: {
  summary?: React.ReactNode;
  question?: Partial<Record<Stage, string>>;
  baseOnly?: boolean;
  anuncio: React.ReactNode;
  descricao: React.ReactNode;
  imagens: React.ReactNode;
}) {
  const { stage } = useProductStage();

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
