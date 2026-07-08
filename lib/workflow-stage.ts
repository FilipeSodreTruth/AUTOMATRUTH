export type StageId = "importar" | "revisar" | "textos" | "fotos" | "exportar";

export type StageCounts = {
  total: number;           // produtos na fila (excluindo proibidos)
  pendingReview: number;   // status pending_review | reviewing
  readyForAi: number;      // revisados sem texto (inclui variacoes elegiveis)
  generatedTexts: number;  // ai_generated aguardando aprovacao
  photosToReview: number;  // fotos pending_review/parciais (regra do dashboard antigo)
  photosGenerating: number;
  readyToExport: number;   // ai_approved + ready_to_export (nao exportados)
  exported: number;
};

export type WorkflowStageResult = {
  current: StageId;
  steps: Array<{ id: StageId; label: string; state: "done" | "current" | "todo" }>;
  phrase: string;
  continueHref: string;
  continueLabel: string;
};

const ORDER: Array<{ id: StageId; label: string }> = [
  { id: "importar", label: "Importar" },
  { id: "revisar", label: "Revisar produtos" },
  { id: "textos", label: "Gerar textos" },
  { id: "fotos", label: "Gerar fotos" },
  { id: "exportar", label: "Exportar" }
];

// Deriva a etapa atual dos contadores. Prioridade = ordem do fluxo: a primeira
// etapa com trabalho pendente e a atual (revisar vence textos, que vence fotos...).
export function workflowStage(c: StageCounts, opts?: { firstPendingId?: string | null }): WorkflowStageResult {
  let current: StageId;
  let phrase: string;
  let continueHref: string;
  let continueLabel: string;

  const done = Math.max(0, c.total - c.pendingReview);

  if (c.total === 0) {
    current = "importar";
    phrase = "Comece importando a planilha de produtos.";
    continueHref = "/import";
    continueLabel = "Importar planilha";
  } else if (c.pendingReview > 0) {
    current = "revisar";
    phrase = `Você está revisando produtos: ${done} de ${c.total} feitos.`;
    continueHref = opts?.firstPendingId ? `/products/${opts.firstPendingId}` : "/products?f=revisar";
    continueLabel = "Continuar revisão";
  } else if (c.readyForAi > 0) {
    current = "textos";
    phrase = `Revisão concluída. ${c.readyForAi} produto${c.readyForAi === 1 ? "" : "s"} pronto${c.readyForAi === 1 ? "" : "s"} para gerar texto.`;
    continueHref = "/products";
    continueLabel = `Gerar textos (${c.readyForAi})`;
  } else if (c.generatedTexts > 0) {
    current = "textos";
    phrase = `${c.generatedTexts} texto${c.generatedTexts === 1 ? "" : "s"} gerado${c.generatedTexts === 1 ? "" : "s"} aguardando sua aprovação.`;
    continueHref = "/products?f=revisar";
    continueLabel = `Aprovar textos (${c.generatedTexts})`;
  } else if (c.photosToReview > 0 || c.photosGenerating > 0) {
    current = "fotos";
    phrase = c.photosToReview > 0
      ? `${c.photosToReview} produto${c.photosToReview === 1 ? "" : "s"} com fotos para aprovar.`
      : `Gerando fotos de ${c.photosGenerating} produto${c.photosGenerating === 1 ? "" : "s"}...`;
    continueHref = c.photosToReview > 0 ? "/products?img=review" : "/products?img=gerada";
    continueLabel = c.photosToReview > 0 ? `Aprovar fotos (${c.photosToReview})` : "Acompanhar fotos";
  } else if (c.readyToExport > 0) {
    current = "exportar";
    phrase = `${c.readyToExport} produto${c.readyToExport === 1 ? "" : "s"} pronto${c.readyToExport === 1 ? "" : "s"} para exportar.`;
    continueHref = "/products?f=prontos";
    continueLabel = `Exportar (${c.readyToExport})`;
  } else {
    current = "exportar";
    phrase = c.exported > 0
      ? `Tudo exportado! ${c.exported} produto${c.exported === 1 ? "" : "s"} enviado${c.exported === 1 ? "" : "s"}.`
      : "Nenhuma etapa pendente.";
    continueHref = "/products?f=exportados";
    continueLabel = "Ver exportados";
  }

  const currentIndex = ORDER.findIndex((s) => s.id === current);
  const allDone = c.total > 0 && c.pendingReview === 0 && c.readyForAi === 0 && c.generatedTexts === 0
    && c.photosToReview === 0 && c.photosGenerating === 0 && c.readyToExport === 0;
  const steps = ORDER.map((s, i) => ({
    ...s,
    state: (i < currentIndex || (allDone && s.id !== "exportar") ? "done" : i === currentIndex ? "current" : "todo") as "done" | "current" | "todo"
  }));

  return { current, steps, phrase, continueHref, continueLabel };
}
