import { describe, it, expect } from "vitest";
import { buildProductReport, finalizeProduct, formatDuration, SEM_DONO, type ReportProduct } from "@/lib/product-report";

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
  { status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
  { status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
  { status: "approved", updatedAt: t("2026-07-01T11:30:00Z") },
  { status: "approved", updatedAt: t("2026-07-01T11:30:00Z") }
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
    const mix = [...QUATRO_FOTOS.slice(0, 3), { status: "rejected", updatedAt: t("2026-07-01T11:30:00Z") }];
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
});

describe("buildProductReport", () => {
  it("agrega por projeto e por usuario, conta nao-finalizados fora", () => {
    const products = [
      prod({ id: "a", projectName: "Projeto A", aiGenerations: [APROVADO], images: QUATRO_FOTOS }),
      prod({
        id: "b",
        projectName: "Projeto A",
        createdAt: t("2026-07-01T09:00:00Z"), // import bem antes do trabalho
        // descricao gerada 08:00 do dia 2, finalizada 09:00 -> esforco 1h
        aiGenerations: [{ ...APROVADO, approvedByEmail: "bia@x.com", approvedAt: t("2026-07-02T09:00:00Z"), createdAt: t("2026-07-02T08:00:00Z") }],
        images: QUATRO_FOTOS.map((i) => ({ ...i, updatedAt: t("2026-07-02T09:00:00Z") }))
      }),
      prod({ id: "c", projectName: "Projeto B", aiGenerations: [], images: [] }) // nao finalizado
    ];
    const r = buildProductReport(products);
    expect(r.totalProducts).toBe(3);
    expect(r.totalFinalized).toBe(2);

    const projA = r.byProject.find((p) => p.projectName === "Projeto A")!;
    expect(projA.finalized).toBe(2);
    // tempo total (span): do 1o import (b, 09:00 dia 1) a ultima finalizacao (b, 09:00 dia 2) = 24h
    expect(projA.spanMs).toBe(24 * 3600 * 1000);
    // ritmo (1 a cada) = span / nº = 24h / 2 = 12h. Fecha com o total (12h × 2 = 24h).
    expect(projA.paceMs).toBe(12 * 3600 * 1000);
    // esteira = vida media do produto: (1h de a + 1h de b) / 2 = 1h. Independe da fila.
    expect(projA.avgPerProductMs).toBe(3600 * 1000);
    expect(r.byProject.find((p) => p.projectName === "Projeto B")).toBeUndefined();

    expect(r.byUser).toEqual([
      { email: "ana@x.com", finalized: 1 },
      { email: "bia@x.com", finalized: 1 }
    ]);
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
