import { describe, expect, it } from "vitest";
import { workflowStage, type StageCounts } from "@/lib/workflow-stage";

const zero: StageCounts = {
  total: 0, pendingReview: 0, readyForAi: 0, generatedTexts: 0,
  photosToReview: 0, photosGenerating: 0, readyToExport: 0, exported: 0
};

describe("workflowStage", () => {
  it("sem produtos -> etapa importar", () => {
    const r = workflowStage(zero);
    expect(r.current).toBe("importar");
    expect(r.continueHref).toBe("/import");
    expect(r.steps[0]).toEqual({ id: "importar", label: "Importar", state: "current" });
  });

  it("com pendentes -> etapa revisar, Continuar abre o primeiro pendente", () => {
    const r = workflowStage({ ...zero, total: 100, pendingReview: 63 }, { firstPendingId: "abc" });
    expect(r.current).toBe("revisar");
    expect(r.continueHref).toBe("/products/abc");
    expect(r.phrase).toBe("Você está revisando produtos: 37 de 100 feitos.");
    expect(r.steps.find((s) => s.id === "importar")?.state).toBe("done");
  });

  it("revisado, faltam textos -> etapa textos", () => {
    const r = workflowStage({ ...zero, total: 10, readyForAi: 4 });
    expect(r.current).toBe("textos");
    expect(r.continueHref).toBe("/products");
    expect(r.continueLabel).toBe("Gerar textos (4)");
  });

  it("textos gerados aguardando aprovacao tambem e etapa textos", () => {
    const r = workflowStage({ ...zero, total: 10, generatedTexts: 3 });
    expect(r.current).toBe("textos");
    expect(r.continueLabel).toBe("Aprovar textos (3)");
    expect(r.continueHref).toBe("/products?f=revisar");
  });

  it("fotos pra revisar ou gerando -> etapa fotos", () => {
    expect(workflowStage({ ...zero, total: 10, photosToReview: 2 }).current).toBe("fotos");
    expect(workflowStage({ ...zero, total: 10, photosToReview: 2 }).continueHref).toBe("/products?img=review");
    expect(workflowStage({ ...zero, total: 10, photosGenerating: 5 }).current).toBe("fotos");
  });

  it("so gerando fotos -> Acompanhar fotos aponta pro filtro gerada (nao review)", () => {
    const r = workflowStage({ ...zero, total: 10, photosGenerating: 5 });
    expect(r.current).toBe("fotos");
    expect(r.continueLabel).toBe("Acompanhar fotos");
    expect(r.continueHref).toBe("/products?img=gerada");
  });

  it("pendingReview maior que total -> frase nao fica negativa (clamp em 0)", () => {
    const r = workflowStage({ ...zero, total: 2, pendingReview: 5 });
    expect(r.phrase).toContain("0 de 2 feitos");
  });

  it("prontos -> etapa exportar", () => {
    const r = workflowStage({ ...zero, total: 10, readyToExport: 7 });
    expect(r.current).toBe("exportar");
    expect(r.continueHref).toBe("/products?f=prontos");
    expect(r.continueLabel).toBe("Exportar (7)");
  });

  it("tudo exportado -> exportar concluida, frase de fim", () => {
    const r = workflowStage({ ...zero, total: 10, exported: 10 });
    expect(r.current).toBe("exportar");
    expect(r.phrase).toBe("Tudo exportado! 10 produtos enviados.");
    expect(r.steps.every((s) => s.state === "done" || s.id === "exportar")).toBe(true);
  });

  it("prioridade: revisar vence textos/fotos/exportar quando ha pendentes", () => {
    const r = workflowStage({ ...zero, total: 10, pendingReview: 1, readyForAi: 5, readyToExport: 3 });
    expect(r.current).toBe("revisar");
  });
});
