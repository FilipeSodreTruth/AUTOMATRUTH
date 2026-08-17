import { describe, it, expect } from "vitest";
import { buildProductReport, finalizeProduct, listFinalized, filterFinalized, tallyByUser, tallyByProject, projectTimeStats, formatDuration, SEM_DONO, type ReportProduct } from "@/lib/product-report";

const t = (iso: string) => new Date(iso);

function prod(over: Partial<ReportProduct> = {}): ReportProduct {
  return {
    id: over.id ?? "p1",
    projectId: over.projectId ?? "proj1",
    projectName: over.projectName ?? "Projeto A",
    createdAt: over.createdAt ?? t("2026-07-01T10:00:00Z"),
    updatedAt: over.updatedAt ?? t("2026-07-01T12:00:00Z"),
    ownImages: over.ownImages,
    aiGenerations: over.aiGenerations ?? [],
    images: over.images ?? []
  };
}

const APROVADO = {
  status: "ai_approved",
  titleSeo: "Titulo",
  descriptionHtml: "<p>desc</p>",
  approvedByEmail: "ana@x.com",
  approvedAt: t("2026-07-01T11:00:00Z"),
  createdAt: t("2026-07-01T10:30:00Z"), // descricao gerada 1h antes de finalizar (foto 11:30)
  updatedAt: t("2026-07-01T11:00:00Z")
};
const QUATRO_FOTOS = [
  { slot: "1-fundo-branco", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
  { slot: "2-especificacoes", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
  { slot: "3-avaliacoes", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
  { slot: "4-ambientada", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") }
];

describe("finalizeProduct", () => {
  it("finaliza com texto aprovado + 4 fotos aprovadas", () => {
    const f = finalizeProduct(prod({ aiGenerations: [APROVADO], images: QUATRO_FOTOS }));
    expect(f).not.toBeNull();
    expect(f!.creditedEmail).toBe("ana@x.com");
    // finalizadoEm = foto mais recente (11:30) > texto (11:00)
    expect(f!.finalizedAt.toISOString()).toBe("2026-07-01T11:30:00.000Z");
    // esforco = finalizadoEm (11:30) - descricao gerada (10:30) = 1h
    expect(f!.processingMs).toBe(3600 * 1000);
  });

  it("NAO finaliza sem texto aprovado (so gerado)", () => {
    const gerado = { ...APROVADO, status: "ai_generated" };
    expect(finalizeProduct(prod({ aiGenerations: [gerado], images: QUATRO_FOTOS }))).toBeNull();
  });

  it("NAO finaliza com so 3 fotos aprovadas", () => {
    expect(finalizeProduct(prod({ aiGenerations: [APROVADO], images: QUATRO_FOTOS.slice(0, 3) }))).toBeNull();
  });

  it("fotos rejeitadas nao contam", () => {
    const mix = [...QUATRO_FOTOS.slice(0, 3), { slot: "4-ambientada", status: "rejected", updatedAt: t("2026-07-01T11:30:00Z") }];
    expect(finalizeProduct(prod({ aiGenerations: [APROVADO], images: mix }))).toBeNull();
  });

  it("modo 'minhas fotos' com 4+ fotos proprias finaliza sem imagens de IA", () => {
    const f = finalizeProduct(
      prod({ aiGenerations: [APROVADO], images: [], ownImages: JSON.stringify(["a", "b", "c", "d"]) })
    );
    expect(f).not.toBeNull();
  });

  it("historico sem approvedByEmail cai em (sem dono)", () => {
    const semDono = { ...APROVADO, approvedByEmail: null, approvedAt: null };
    const f = finalizeProduct(prod({ aiGenerations: [semDono], images: QUATRO_FOTOS }));
    expect(f!.creditedEmail).toBe(SEM_DONO);
    // sem approvedAt -> usa updatedAt da geracao como base do texto
    expect(f).not.toBeNull();
  });

  it("NAO finaliza contando slots extras (5/6) no lugar dos 4 principais", () => {
    const tresPrincipaisMaisDoisExtras = [
      { slot: "1-fundo-branco", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
      { slot: "2-especificacoes", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
      { slot: "3-avaliacoes", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
      { slot: "5-referencia-1", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
      { slot: "6-referencia-2", status: "approved", updatedAt: t("2026-07-01T11:30:00Z") }
    ];
    expect(
      finalizeProduct(prod({ aiGenerations: [APROVADO], images: tresPrincipaisMaisDoisExtras }))
    ).toBeNull();
  });
});

const B_PROD = {
  id: "b",
  projectName: "Projeto A",
  createdAt: t("2026-07-01T09:00:00Z"),
  aiGenerations: [{ ...APROVADO, approvedByEmail: "bia@x.com", approvedAt: t("2026-07-02T09:00:00Z"), createdAt: t("2026-07-02T08:00:00Z") }],
  images: QUATRO_FOTOS.map((i) => ({ ...i, updatedAt: t("2026-07-02T09:00:00Z") }))
};

describe("buildProductReport", () => {
  it("por projeto: importados, finalizados, %, tempo e media", () => {
    const products = [
      prod({ id: "a", projectName: "Projeto A", aiGenerations: [APROVADO], images: QUATRO_FOTOS }),
      prod(B_PROD),
      prod({ id: "c", projectId: "proj2", projectName: "Projeto B", aiGenerations: [], images: [] }) // importado, nao finalizado
    ];
    const r = buildProductReport(products);
    expect(r.totalImported).toBe(3);
    expect(r.totalFinalized).toBe(2);

    const projA = r.byProject.find((p) => p.projectName === "Projeto A")!;
    expect(projA.imported).toBe(2);
    expect(projA.finalized).toBe(2);
    expect(projA.pct).toBe(100);
    // tempo total (span): do 1o import (b, 09:00 dia 1) a ultima finalizacao (b, 09:00 dia 2) = 24h
    expect(projA.spanMs).toBe(24 * 3600 * 1000);
    // media/produto = tempo total / nº = 24h / 2 = 12h.
    expect(projA.avgPerProductMs).toBe(12 * 3600 * 1000);

    // Projeto B aparece com importados=1, finalizados=0, 0%.
    const projB = r.byProject.find((p) => p.projectName === "Projeto B")!;
    expect(projB.imported).toBe(1);
    expect(projB.finalized).toBe(0);
    expect(projB.pct).toBe(0);
  });
});

describe("produtividade por periodo/usuario", () => {
  const products = [
    prod({ id: "a", projectName: "Projeto A", aiGenerations: [APROVADO], images: QUATRO_FOTOS }), // ana, finalizado 07-01 11:30
    prod(B_PROD) // bia, finalizado 07-02 09:00
  ];
  const finalized = listFinalized(products);

  it("filtra por periodo (finalizedAt >= since)", () => {
    // corte no dia 2 as 00:00 -> so o produto b (bia, finalizado dia 2) passa
    const since = t("2026-07-02T00:00:00Z").getTime();
    const f = filterFinalized(finalized, { sinceMs: since });
    expect(f.map((x) => x.creditedEmail)).toEqual(["bia@x.com"]);
  });

  it("filtra por usuario", () => {
    expect(filterFinalized(finalized, { email: "ana@x.com" }).length).toBe(1);
  });

  it("tallyByUser e tallyByProject", () => {
    expect(tallyByUser(finalized)).toEqual([
      { email: "ana@x.com", finalized: 1 },
      { email: "bia@x.com", finalized: 1 }
    ]);
    const bia = filterFinalized(finalized, { email: "bia@x.com" });
    expect(tallyByProject(bia)).toEqual([{ projectId: "proj1", projectName: "Projeto A", finalized: 1 }]);
  });

  it("projectTimeStats: contagem + tempo total + media por projeto do conjunto", () => {
    // Os 2 finalizados sao do mesmo projeto (proj1). span = 1o import (b, 07-01 09:00)
    // ate ultima finalizacao (b, 07-02 09:00) = 24h. media = 24h / 2 = 12h.
    const stats = projectTimeStats(finalized);
    expect(stats).toHaveLength(1);
    expect(stats[0].projectName).toBe("Projeto A");
    expect(stats[0].finalized).toBe(2);
    expect(stats[0].spanMs).toBe(24 * 3600 * 1000);
    expect(stats[0].avgPerProductMs).toBe(12 * 3600 * 1000);
  });
});

describe("formatDuration", () => {
  it("formata dias, horas e minutos", () => {
    expect(formatDuration(0)).toBe("—");
    expect(formatDuration(12 * 60000)).toBe("12min");
    expect(formatDuration((3 * 60 + 20) * 60000)).toBe("3h 20min");
    expect(formatDuration(2 * 1440 * 60000 + 3 * 3600 * 1000)).toBe("2d 3h");
  });
});
