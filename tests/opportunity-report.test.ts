import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildOpportunityReport,
  type OpportunityReportStudy
} from "@/lib/opportunities/report";

const { sourcingBatchFindFirst, completeOpportunityStudy } = vi.hoisted(() => ({
  sourcingBatchFindFirst: vi.fn(),
  completeOpportunityStudy: vi.fn()
}));

vi.mock("@/lib/session", () => ({ getSessionUser: vi.fn(), isAdmin: vi.fn() }));
vi.mock("@/lib/project-context", () => ({ getCurrentProject: vi.fn() }));
vi.mock("@/lib/prisma", () => ({
  prisma: { sourcingBatch: { findFirst: sourcingBatchFindFirst } }
}));
vi.mock("@/lib/opportunities/complete-study", () => ({ completeOpportunityStudy }));

import * as opportunityReportRoute from "@/app/api/opportunities/studies/[id]/report/route";
import { GET, POST } from "@/app/api/opportunities/studies/[id]/report/route";
import { getCurrentProject } from "@/lib/project-context";
import { getSessionUser, isAdmin } from "@/lib/session";
import { OpportunityResultsTable } from "@/components/opportunities/OpportunityResultsTable";

const admin = { id: "admin-1", email: "admin@example.com", name: "Admin", role: "admin", theme: null };
const operator = { ...admin, id: "operator-1", role: "operador" };
const project = { id: "project-1", ownerId: admin.id };
const firstPrerequisiteHash = "a".repeat(64);
const secondPrerequisiteHash = "b".repeat(64);
const reportTime = new Date("2026-08-02T12:00:00.000Z");

function reportContext(id = "study-1") {
  return { params: Promise.resolve({ id }) };
}

function reportStudy(): OpportunityReportStudy {
  return {
    name: "Piloto Verão 2027",
    createdAt: new Date("2026-08-02T12:00:00.000Z"),
    sampleManifest: JSON.stringify([
      { sourceCode: "6385", sampleOrder: 1 },
      { sourceCode: "SKU-2", sampleOrder: 2 }
    ]),
    items: [
      {
        id: "item-2",
        createdAt: new Date("2026-08-02T12:00:02.000Z"),
        sourceCode: "SKU-2",
        inputName: "Top Move",
        brand: "+Marca",
        segment: "Adulto",
        garmentType: "Top",
        demandLevel: "moderate",
        competitionLevel: "high",
        priceEvidenceJson: JSON.stringify({ min: 50, q1: 62.5, median: 75, q3: 87.5, max: 100 }),
        evidenceConfidence: "medium",
        conclusion: "small_batch_test",
        conclusionReasons: JSON.stringify({ reasons: ["conclusion:small_test_matrix_match"] }),
        researchPrerequisiteHash: secondPrerequisiteHash,
        finalistProductReviewId: null,
        evidences: [],
        comparables: [{ included: true }, { included: null }]
      },
      {
        id: "item-1",
        createdAt: new Date("2026-08-02T12:00:01.000Z"),
        sourceCode: "6385",
        inputName: "Legging com bolso",
        brand: "Sango's Fitness",
        segment: "Plus Size",
        garmentType: "Legging",
        demandLevel: "strong",
        competitionLevel: "medium",
        priceEvidenceJson: JSON.stringify({ min: 79, q1: 89, median: 99, q3: 109, max: 499 }),
        evidenceConfidence: "high",
        conclusion: "investigate_first",
        conclusionReasons: JSON.stringify({
          reasons: [
            "demand:confirmed_specific_official_signal",
            "conclusion:strong_demand_with_competitive_space"
          ]
        }),
        researchPrerequisiteHash: firstPrerequisiteHash,
        finalistProductReviewId: "review-6385",
        evidences: [
          { source: "catalog", capturedAt: new Date("2026-07-30T08:00:00.000Z"), prerequisiteHash: firstPrerequisiteHash, staleAt: null },
          { source: "ml_official", capturedAt: new Date("2026-08-01T10:00:00.000Z"), prerequisiteHash: firstPrerequisiteHash, staleAt: null },
          { source: "ml_official", capturedAt: new Date("2026-08-01T10:05:00.000Z"), prerequisiteHash: firstPrerequisiteHash, staleAt: null },
          { source: "public_page", capturedAt: new Date("2026-08-01T10:10:00.000Z"), prerequisiteHash: firstPrerequisiteHash, staleAt: null }
        ],
        comparables: [{ included: false }, { included: false }, { included: true }, { included: null }]
      }
    ]
  };
}

describe("buildOpportunityReport", () => {
  it("gera BOM, colunas exatas e uma linha por item na ordem do manifesto", () => {
    const csv = buildOpportunityReport(reportStudy());
    const lines = csv.slice(1).split("\r\n");

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(lines[0]).toBe(
      "Código,Produto,Marca,Segmento,Peça,Demanda,Concorrência,Preço mínimo,Preço Q1,Preço mediano,Preço Q3,Preço máximo,Confiança,Decisão,Justificativas,Fontes oficiais,Capturas públicas,Comparáveis excluídos,Intervalo de captura,ID do produto finalista"
    );
    expect(lines).toHaveLength(4);
    expect(lines[1]).toContain("6385,Legging com bolso,Sango's Fitness,Plus Size,Legging,Forte,Média");
    expect(lines[1]).toContain(",Alta,Investigar primeiro,");
    expect(lines[2]).toContain("SKU-2");
    expect(csv.replaceAll("\r\n", "")).not.toContain("\n");
  });

  it("usa somente evidências das fontes reais, excluídos explícitos e datas persistidas", () => {
    const firstRow = buildOpportunityReport(reportStudy()).slice(1).split("\r\n")[1];

    expect(firstRow).toContain(",2,1,2,2026-08-01T10:00:00.000Z — 2026-08-01T10:10:00.000Z,review-6385");
    expect(firstRow).not.toContain("2026-07-30T08:00:00.000Z");

    const secondRow = buildOpportunityReport(reportStudy()).slice(1).split("\r\n")[2];
    expect(secondRow).toContain(",0,0,0,Ausente,Ausente");
  });

  it("inclui validade futura e ignora evidências expiradas ou de pré-requisito superseded", () => {
    const study = reportStudy();
    study.items[1].evidences.push(
      {
        source: "ml_official",
        capturedAt: new Date("2026-07-01T09:00:00.000Z"),
        prerequisiteHash: firstPrerequisiteHash,
        staleAt: new Date("2026-07-02T09:00:00.000Z")
      },
      {
        source: "public_page",
        capturedAt: new Date("2026-08-02T11:00:00.000Z"),
        prerequisiteHash: "c".repeat(64),
        staleAt: null
      },
      {
        source: "ml_official",
        capturedAt: new Date("2026-08-01T10:15:00.000Z"),
        prerequisiteHash: firstPrerequisiteHash,
        staleAt: new Date("2026-08-03T12:00:00.000Z")
      }
    );

    const firstRow = buildOpportunityReport(study, reportTime).slice(1).split("\r\n")[1];

    expect(firstRow).toContain(",3,1,2,2026-08-01T10:00:00.000Z — 2026-08-01T10:15:00.000Z,review-6385");
    expect(firstRow).not.toContain("2026-07-01T09:00:00.000Z");
    expect(firstRow).not.toContain("2026-08-02T11:00:00.000Z");
  });

  it("escapa RFC4180 e neutraliza fórmulas em texto sem alterar números", () => {
    const study = reportStudy();
    study.items[1].inputName = "=HYPERLINK(\"https://example.invalid\",\"clique\")";
    study.items[1].brand = "\t@SOMA(A1:A2)";
    study.items[1].segment = "-2+3";
    study.items[1].garmentType = "@comando";
    study.items[0].inputName = "Top, linha \"Move\"\r\nEdição";

    const csv = buildOpportunityReport(study);

    expect(csv).toContain("\"'=HYPERLINK(\"\"https://example.invalid\"\",\"\"clique\"\")\"");
    expect(csv).toContain("'\t@SOMA(A1:A2)");
    expect(csv).toContain("'+Marca");
    expect(csv).toContain("'-2+3");
    expect(csv).toContain("'@comando");
    expect(csv).toContain(",79,89,99,109,499,");
    expect(csv).toContain("\"Top, linha \"\"Move\"\"\r\nEdição\"");
  });

  it("traduz motivos persistidos e torna ausências explícitas sem fabricar dados", () => {
    const study = reportStudy();
    study.items[1].priceEvidenceJson = "{invalido";
    study.items[1].conclusionReasons = null;
    study.items[1].demandLevel = null;

    const csv = buildOpportunityReport(study);
    const firstRow = csv.slice(1).split("\r\n")[1];

    expect(firstRow).toContain(",Ausente,Média,Ausente,Ausente,Ausente,Ausente,Ausente,Alta,Investigar primeiro,Ausente,");
    expect(buildOpportunityReport(reportStudy())).toContain("Sinal oficial específico confirmado; Demanda forte com espaço competitivo");
    expect(csv.toLowerCase()).not.toContain("score");
    expect(csv.toLowerCase()).not.toContain("vendas estimadas");
  });

  it("descreve concentração de anúncios sem alegar vendas e não oculta códigos desconhecidos", () => {
    const study = reportStudy();
    study.items[1].conclusionReasons = JSON.stringify({
      reasons: [
        "competition:alert:top3_seller_share",
        "future:reason_not_mapped"
      ]
    });

    const csv = buildOpportunityReport(study);

    expect(csv).toContain("Os três vendedores mais recorrentes concentram os anúncios da amostra");
    expect(csv).toContain("Código não reconhecido: future:reason_not_mapped");
    expect(csv).not.toMatch(/vendas concentradas/i);
  });
});

describe("GET /api/opportunities/studies/:id/report", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSessionUser).mockResolvedValue(admin as never);
    vi.mocked(isAdmin).mockImplementation((user) => user?.role === "admin");
    vi.mocked(getCurrentProject).mockResolvedValue(project as never);
    sourcingBatchFindFirst.mockResolvedValue({
      ...reportStudy(),
      id: "study-1",
      status: "completed"
    });
    completeOpportunityStudy.mockResolvedValue({ ok: true, status: "completed", idempotent: false, updatedItems: 30 });
  });

  it("exige sessão, administrador e projeto atual antes de consultar o estudo", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null);
    expect((await GET(new Request("http://localhost/report"), reportContext())).status).toBe(401);

    vi.mocked(getSessionUser).mockResolvedValueOnce(operator as never);
    expect((await GET(new Request("http://localhost/report"), reportContext())).status).toBe(403);

    vi.mocked(getCurrentProject).mockResolvedValueOnce(null);
    expect((await GET(new Request("http://localhost/report"), reportContext())).status).toBe(400);

    expect(sourcingBatchFindFirst).not.toHaveBeenCalled();
  });

  it("mantém IDOR opaco com id, projeto, criador e studyType no mesmo filtro", async () => {
    sourcingBatchFindFirst.mockResolvedValueOnce(null);

    const response = await GET(new Request("http://localhost/report"), reportContext("study-fora-do-escopo"));

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ ok: false, error: "Estudo nao encontrado." });
    expect(sourcingBatchFindFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        id: "study-fora-do-escopo",
        projectId: project.id,
        userId: admin.id,
        studyType: "catalog_opportunity"
      }
    }));
  });

  it.each(["draft", "review", "partial", "partial_failure"])(
    "recusa estudo %s sem apresentar CSV parcial como completo",
    async (status) => {
      sourcingBatchFindFirst.mockResolvedValueOnce({ ...reportStudy(), status });

      const response = await GET(new Request("http://localhost/report"), reportContext());

      expect(response.status).toBe(409);
      expect(response.headers.get("content-type")).toContain("application/json");
      expect(await response.json()).toEqual({
        ok: false,
        error: "O relatório só pode ser exportado quando o estudo estiver concluído."
      });
    }
  );

  it("baixa apenas dados selecionados do estudo completed com headers privados e filename seguro", async () => {
    sourcingBatchFindFirst.mockResolvedValueOnce({
      ...reportStudy(),
      name: "../Piloto Verão\r\n\"2027",
      status: "completed"
    });

    const response = await GET(new Request("http://localhost/report"), reportContext());
    const bytes = new Uint8Array(await response.arrayBuffer());
    const body = Buffer.from(bytes).toString("utf8");

    expect(response.status).toBe(200);
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(body.startsWith("\uFEFF")).toBe(true);
    expect(body).toContain("6385,Legging com bolso");
    expect(response.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(response.headers.get("content-disposition")).toBe(
      'attachment; filename="oportunidades-piloto-verao-2027-2026-08-02.csv"'
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");

    const query = sourcingBatchFindFirst.mock.calls[0][0];
    expect(query.select).toMatchObject({
      name: true,
      status: true,
      createdAt: true,
      sampleManifest: true,
      items: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: expect.objectContaining({
          sourceCode: true,
          conclusionReasons: true,
          researchPrerequisiteHash: true,
          finalistProductReviewId: true,
          evidences: {
            where: {
              source: { in: ["ml_official", "public_page"] },
              OR: [{ staleAt: null }, { staleAt: { gt: expect.any(Date) } }]
            },
            select: { source: true, capturedAt: true, prerequisiteHash: true, staleAt: true }
          },
          comparables: { select: { included: true } }
        })
      }
    });
    expect(JSON.stringify(query)).not.toMatch(/rawPayload|rawData|url|permalink|score/i);
  });

  it("expõe somente GET, POST e configuração aceitos pelo Next", () => {
    expect(Object.keys(opportunityReportRoute).sort()).toEqual(["GET", "POST", "dynamic"]);
  });
});

describe("POST /api/opportunities/studies/:id/report", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getSessionUser).mockResolvedValue(admin as never);
    vi.mocked(isAdmin).mockImplementation((user) => user?.role === "admin");
    vi.mocked(getCurrentProject).mockResolvedValue(project as never);
    completeOpportunityStudy.mockResolvedValue({ ok: true, status: "completed", idempotent: false, updatedItems: 30 });
  });

  it("exige sessão, admin e projeto antes de tentar concluir", async () => {
    vi.mocked(getSessionUser).mockResolvedValueOnce(null);
    expect((await POST(new Request("http://localhost/report", { method: "POST" }), reportContext())).status).toBe(401);

    vi.mocked(getSessionUser).mockResolvedValueOnce(operator as never);
    expect((await POST(new Request("http://localhost/report", { method: "POST" }), reportContext())).status).toBe(403);

    vi.mocked(getCurrentProject).mockResolvedValueOnce(null);
    expect((await POST(new Request("http://localhost/report", { method: "POST" }), reportContext())).status).toBe(400);
    expect(completeOpportunityStudy).not.toHaveBeenCalled();
  });

  it("repassa estudo, projeto e criador ao completion autoritativo", async () => {
    const response = await POST(new Request("http://localhost/report", { method: "POST" }), reportContext("study-2"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, status: "completed", idempotent: false, updatedItems: 30 });
    expect(completeOpportunityStudy).toHaveBeenCalledWith({
      batchId: "study-2",
      projectId: project.id,
      userId: admin.id
    });
  });

  it.each([
    ["study_not_found", 404],
    ["study_not_ready", 409],
    ["comparables_pending", 409],
    ["concurrent_change", 409]
  ])("preserva falha conservadora %s", async (code, status) => {
    completeOpportunityStudy.mockResolvedValueOnce({
      ok: false,
      code,
      error: "Não foi possível concluir.",
      issues: ["P-001: pendência explicada."]
    });

    const response = await POST(new Request("http://localhost/report", { method: "POST" }), reportContext());

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({
      ok: false,
      code,
      error: "Não foi possível concluir.",
      issues: ["P-001: pendência explicada."]
    });
  });
});

describe("download do relatório na tabela de oportunidades", () => {
  beforeEach(() => vi.stubGlobal("React", React));
  afterEach(() => vi.unstubAllGlobals());

  it("aponta o download real para o estudo completed exibido", () => {
    const html = renderToStaticMarkup(createElement(OpportunityResultsTable, {
      rows: [],
      studyId: "study-selected-2",
      studyStatus: "completed"
    }));

    expect(html).toContain('href="/api/opportunities/studies/study-selected-2/report"');
    expect(html).toContain("Baixar relatório CSV");
    expect(html).toContain("download");
  });

  it.each([
    ["review", "Relatório disponível após a conclusão do estudo."],
    ["partial_failure", "Relatório indisponível porque o estudo tem falhas parciais."]
  ])("explica de forma acessível por que o status %s não permite download", (studyStatus, message) => {
    const html = renderToStaticMarkup(createElement(OpportunityResultsTable, {
      rows: [],
      studyId: "study-selected-2",
      studyStatus
    }));

    expect(html).not.toContain("/api/opportunities/studies/study-selected-2/report");
    expect(html).toContain('role="status"');
    expect(html).toContain(message);
  });
});
