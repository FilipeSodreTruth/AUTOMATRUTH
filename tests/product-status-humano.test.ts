import { describe, expect, it } from "vitest";
import { imageCategory, matchesFilter, statusHumano } from "@/lib/product-status-humano";

const base = { status: "pending_review", images: [] as Array<{ status: string }> };

describe("statusHumano", () => {
  it("proibido tem prioridade maxima", () => {
    const r = statusHumano({ ...base, status: "prohibited", blingExportedAt: new Date() });
    expect(r).toEqual({ text: "Proibido em marketplace", tone: "danger", group: "proibido" });
  });

  it("exportado pro Bling vence os demais estados", () => {
    const r = statusHumano({ ...base, status: "ai_approved", blingExportedAt: "2026-07-01T00:00:00Z" });
    expect(r).toEqual({ text: "Exportado pro Bling", tone: "info", group: "exportado" });
  });

  it("status exported (planilha) tambem conta como exportado", () => {
    expect(statusHumano({ ...base, status: "exported" }).group).toBe("exportado");
  });

  it("exportado so pro Olist", () => {
    const r = statusHumano({ ...base, status: "ai_approved", olistExportedAt: "2026-07-08T00:00:00Z" });
    expect(r).toEqual({ text: "Exportado pro Olist", tone: "info", group: "exportado" });
  });

  it("exportado pros dois ERPs (Bling + Olist)", () => {
    const r = statusHumano({ ...base, status: "ai_approved", blingExportedAt: new Date(), olistExportedAt: new Date() });
    expect(r).toEqual({ text: "Exportado ✓", tone: "info", group: "exportado" });
    // status exported (planilha) conta como Bling: com olist junto vira "ambos".
    expect(statusHumano({ ...base, status: "exported", olistExportedAt: new Date() }).text).toBe("Exportado ✓");
  });

  it("so Bling continua como antes (nao regressao)", () => {
    const r = statusHumano({ ...base, status: "ai_approved", blingExportedAt: new Date() });
    expect(r).toEqual({ text: "Exportado pro Bling", tone: "info", group: "exportado" });
  });

  it("pendente de revisao", () => {
    expect(statusHumano({ ...base, status: "pending_review" })).toEqual({
      text: "Falta revisar", tone: "warn", group: "revisar"
    });
    expect(statusHumano({ ...base, status: "reviewing" }).text).toBe("Falta revisar");
  });

  it("gerando texto", () => {
    expect(statusHumano({ ...base, status: "ai_pending" })).toEqual({
      text: "Gerando texto...", tone: "info", group: "andamento"
    });
  });

  it("gerando fotos mostra progresso x/4 (rejeitadas nao contam)", () => {
    const r = statusHumano({
      ...base,
      status: "ai_approved",
      images: [{ status: "generating" }, { status: "approved" }, { status: "rejected" }]
    });
    expect(r).toEqual({ text: "Gerando fotos (1/4)", tone: "info", group: "andamento" });
  });

  it("texto gerado aguarda aprovacao humana", () => {
    expect(statusHumano({ ...base, status: "ai_generated" })).toEqual({
      text: "Texto para aprovar", tone: "warn", group: "revisar"
    });
  });

  it("fotos aguardando aprovacao humana", () => {
    const r = statusHumano({
      ...base,
      status: "ai_approved",
      images: [{ status: "pending_review" }, { status: "approved" }]
    });
    expect(r).toEqual({ text: "Fotos para aprovar (2/4)", tone: "warn", group: "revisar" });
  });

  it("pronto para exportar: texto aprovado e fotos resolvidas (4/4 ou fotos proprias)", () => {
    const fourApproved = Array(4).fill({ status: "approved" });
    expect(statusHumano({ ...base, status: "ai_approved", images: fourApproved })).toEqual({
      text: "Pronto para exportar", tone: "ok", group: "pronto"
    });
    const fourOwn = JSON.stringify(["http://x/1.jpg", "http://x/2.jpg", "http://x/3.jpg", "http://x/4.jpg"]);
    expect(statusHumano({ ...base, status: "ready_to_export", useOwnImages: true, ownImages: fourOwn }).group).toBe("pronto");
  });

  it("NAO fica pronto sem as 4 fotos de verdade (bug real: produto pulava foto)", () => {
    // Texto aprovado mas NENHUMA foto gerada/pendente ainda - nao pode ser "pronto".
    expect(statusHumano({ ...base, status: "ai_approved", images: [] }).group).not.toBe("pronto");
    // Modo "minhas fotos" ligado no toggle mas nada subido ainda - nao pode ser "pronto".
    expect(statusHumano({ ...base, status: "ai_approved", useOwnImages: true, ownImages: null }).group).not.toBe("pronto");
    expect(statusHumano({ ...base, status: "ai_approved", useOwnImages: true, ownImages: JSON.stringify(["http://x/1.jpg"]) }).group).not.toBe("pronto");
    // Sobra de ownImages de uma troca de modo antiga, com useOwnImages desligado -
    // nao deve contar como "minhas fotos" nem destravar "pronto" sem as 4 de IA aprovadas.
    const stale = { ...base, status: "ai_approved", useOwnImages: false, ownImages: JSON.stringify(["http://x/1.jpg", "http://x/2.jpg", "http://x/3.jpg", "http://x/4.jpg"]), images: [{ status: "approved" }, { status: "approved" }] };
    expect(statusHumano(stale).group).not.toBe("pronto");
  });

  it("revisado mas sem texto ainda", () => {
    for (const status of ["confirmed", "partial_reference", "visual_reference", "manual_source", "ignored_ml", "variation_no_ml"]) {
      expect(statusHumano({ ...base, status })).toEqual({
        text: "Falta gerar o texto", tone: "muted", group: "revisar"
      });
    }
  });

  it("erros viram avisos acionaveis", () => {
    expect(statusHumano({ ...base, status: "export_error" })).toEqual({
      text: "Erro ao exportar", tone: "danger", group: "revisar"
    });
    expect(statusHumano({ ...base, status: "ai_rejected" })).toEqual({
      text: "Texto reprovado", tone: "warn", group: "revisar"
    });
  });

  it("status desconhecido cai no fallback sem quebrar", () => {
    const r = statusHumano({ ...base, status: "algo_novo" });
    expect(r.group).toBe("revisar");
    expect(r.text).toBe("algo_novo");
  });
});

describe("tabela de medidas nao conta como uma das 4 (conjunto roupa)", () => {
  const tresIA = [
    { slot: "1-fundo-branco", status: "approved" },
    { slot: "2-especificacoes", status: "approved" },
    { slot: "3-avaliacoes", status: "approved" }
  ];
  const tabela = { slot: "tabela-medidas", status: "approved" };

  it("3 fotos de IA + tabela aprovada NAO e pronto - e '3/4' na tela", () => {
    const r = statusHumano({ ...base, status: "ai_approved", images: [...tresIA, tabela] });
    expect(r.group).not.toBe("pronto");
    expect(r.text).toBe("Fotos para aprovar (3/4)");
    expect(matchesFilter({ ...base, status: "ai_approved", images: [...tresIA, tabela] }, "prontos")).toBe(false);
  });

  it("slot de referencia 5/6 CONTINUA contando aqui - projeto do conjunto padrao nao muda de status", () => {
    // Regressao da Fase 5: a primeira versao do fix excluiu 5/6 junto da tabela
    // e mudou o "X/4" de projeto padrao que usa foto de referencia por categoria.
    const r = statusHumano({
      ...base,
      status: "ai_approved",
      images: [...tresIA, { slot: "5-referencia-1", status: "approved" }]
    });
    expect(r.text).toBe("Pronto para exportar");
    expect(r.group).toBe("pronto");
  });

  it("a contagem exibida nunca passa de 4", () => {
    const quatroIA = [...tresIA, { slot: "4-ambientada", status: "pending_review" }];
    const r = statusHumano({ ...base, status: "ai_approved", images: [...quatroIA, { slot: "tabela-medidas", status: "pending_review" }] });
    expect(r.text).toBe("Fotos para aprovar (4/4)");
  });

  it("as 4 de IA aprovadas continuam prontas, com ou sem tabela", () => {
    const quatroIA = [...tresIA, { slot: "4-ambientada", status: "approved" }];
    expect(statusHumano({ ...base, status: "ai_approved", images: [...quatroIA, tabela] }).group).toBe("pronto");
    expect(imageCategory({ images: [...quatroIA, tabela] })).toBe("approved");
    expect(imageCategory({ images: [...tresIA, tabela] })).toBe("review");
  });
});

describe("imageCategory", () => {
  it("minhas fotos vence tudo (so quando o MODO esta ligado)", () => {
    expect(imageCategory({ useOwnImages: true, images: [{ status: "generating" }] })).toBe("own");
    // Sobra de ownImages sem o modo ligado nao deve mais contar como "own" (era o bug).
    expect(imageCategory({ ownImages: JSON.stringify(["http://x/1.jpg"]), images: [] })).toBe("none");
  });
  it("4 aprovadas = approved", () => {
    expect(imageCategory({ images: Array(4).fill({ status: "approved" }) })).toBe("approved");
  });
  it("pendencia = review; gerando = generating; nada = none", () => {
    expect(imageCategory({ images: [{ status: "pending_review" }] })).toBe("review");
    expect(imageCategory({ images: [{ status: "generating" }] })).toBe("generating");
    expect(imageCategory({ images: [] })).toBe("none");
    expect(imageCategory({ images: [{ status: "rejected" }] })).toBe("none");
  });
});

describe("matchesFilter", () => {
  it("filtros do operador mapeiam por grupo", () => {
    const pendente = { ...base, status: "pending_review" };
    const pronto = { ...base, status: "ai_approved", images: Array(4).fill({ status: "approved" }) };
    const exportado = { ...base, status: "exported" };
    expect(matchesFilter(pendente, "revisar")).toBe(true);
    expect(matchesFilter(pendente, "prontos")).toBe(false);
    expect(matchesFilter(pronto, "prontos")).toBe(true);
    expect(matchesFilter(exportado, "exportados")).toBe(true);
    expect(matchesFilter({ ...base, status: "ai_approved", olistExportedAt: new Date() }, "exportados")).toBe(true);
    expect(matchesFilter(exportado, "todos")).toBe(true);
    expect(matchesFilter(pendente, "qualquer_coisa")).toBe(true); // filtro invalido = todos
  });
});
