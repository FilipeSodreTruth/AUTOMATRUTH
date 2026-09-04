import { describe, it, expect } from "vitest";
import { buildCodexUsageRows, buildDailyVolume, buildProjectSpend } from "@/lib/codex-usage-report";

describe("buildCodexUsageRows", () => {
  it("classifica estado por percentual e ordena do mais critico pro mais folgado", () => {
    const rows = buildCodexUsageRows([
      { id: "ok@x.com", planType: "plus", primaryPercent: 10, primaryWindowMin: 10080, primaryResetsAt: null, updatedAt: new Date() },
      { id: "critico@x.com", planType: "prolite", primaryPercent: 90, primaryWindowMin: 10080, primaryResetsAt: null, updatedAt: new Date() },
      { id: "atencao@x.com", planType: "prolite", primaryPercent: 70, primaryWindowMin: 10080, primaryResetsAt: null, updatedAt: new Date() },
    ]);
    expect(rows.map((r) => r.id)).toEqual(["critico@x.com", "atencao@x.com", "ok@x.com"]);
    expect(rows.map((r) => r.estado)).toEqual(["critico", "atencao", "ok"]);
  });

  // Pedido do dono, 2026-09-04: so mostra conta Codex REAL confirmada pelo
  // robo (readCodexAccountIdentity, id ja em formato de email). Antes disso o
  // fallback (login do app) aparecia como "palpite" - confundia, dava a
  // impressao de conta real que nunca existiu. O time so tem 5 contas Codex
  // de verdade, entao uma linha sem identidade real ainda nao tem informacao
  // nenhuma de valor pra mostrar - fica de fora ate o robo ser reaberto.
  it("id que nao veio do robo (nao esta em formato de email) fica de fora", () => {
    const rows = buildCodexUsageRows([
      { id: "suporte@truthcommerce.com.br", planType: "prolite", primaryPercent: 33, primaryWindowMin: 10080, primaryResetsAt: new Date(), updatedAt: new Date() },
      { id: "u-app-login-antigo", planType: "prolite", primaryPercent: 89, primaryWindowMin: 10080, primaryResetsAt: new Date(), updatedAt: new Date() },
    ]);
    expect(rows.map((r) => r.id)).toEqual(["suporte@truthcommerce.com.br"]);
    expect(rows[0].email).toBe("suporte@truthcommerce.com.br");
  });
});

describe("buildProjectSpend", () => {
  // Pedido do dono, 2026-09-03: "quero saber quem esta gastando" pelo dono do
  // projeto, sem precisar que cada um tenha conta Codex propria primeiro.
  it("agrupa por projeto e por dono, calculando % do dono sobre o total", () => {
    const owners = new Map([
      ["u-sofre", { name: "Sofré", email: "sofre@x.com" }],
      ["u-silva", { name: "Silva", email: "silva@x.com" }],
    ]);
    const rows = [
      { tokensTotal: 100, productReview: { project: { id: "p1", name: "Infinium", ownerId: "u-sofre" } } },
      { tokensTotal: 200, productReview: { project: { id: "p1", name: "Infinium", ownerId: "u-sofre" } } },
      { tokensTotal: 500, productReview: { project: { id: "p2", name: "Real Print", ownerId: "u-silva" } } },
    ];
    const { porProjeto, porDono } = buildProjectSpend(rows, owners);

    expect(porProjeto).toEqual([
      { projectId: "p2", projectName: "Real Print", ownerLabel: "Silva", imagens: 1, tokens: 500, codexAccounts: [] },
      { projectId: "p1", projectName: "Infinium", ownerLabel: "Sofré", imagens: 2, tokens: 300, codexAccounts: [] },
    ]);
    expect(porDono.map((d) => d.ownerLabel)).toEqual(["Silva", "Sofré"]);
    expect(porDono.find((d) => d.ownerLabel === "Sofré")).toMatchObject({ imagens: 2, tokens: 300, pct: 37.5 });
  });

  // Pedido do dono, 2026-09-04: "preciso saber qual conta foi usada" - a conta
  // Codex REAL vem por imagem (ProductImage.codexAccountEmail), agregada em
  // Set por projeto/dono pra cobrir o caso de mais de uma conta no periodo.
  it("agrega as contas Codex REAIS distintas por projeto e por dono", () => {
    const owners = new Map([["u-sofre", { name: "Sofré", email: "sofre@x.com" }]]);
    const rows = [
      { tokensTotal: 100, codexAccountEmail: "conta-a@gmail.com", productReview: { project: { id: "p1", name: "Infinium", ownerId: "u-sofre" } } },
      { tokensTotal: 200, codexAccountEmail: "conta-b@gmail.com", productReview: { project: { id: "p1", name: "Infinium", ownerId: "u-sofre" } } },
      { tokensTotal: 50, codexAccountEmail: null, productReview: { project: { id: "p1", name: "Infinium", ownerId: "u-sofre" } } },
    ];
    const { porProjeto, porDono } = buildProjectSpend(rows, owners);
    expect(porProjeto[0].codexAccounts).toEqual(["conta-a@gmail.com", "conta-b@gmail.com"]);
    expect(porDono[0].codexAccounts).toEqual(["conta-a@gmail.com", "conta-b@gmail.com"]);
  });

  it("imagem sem projeto (produto sem projectId) nao quebra, cai em '(sem projeto)'", () => {
    const { porProjeto } = buildProjectSpend([{ tokensTotal: 50, productReview: { project: null } }], new Map());
    expect(porProjeto[0]).toMatchObject({ projectId: "(sem projeto)", projectName: "(sem projeto)" });
  });
});

describe("buildDailyVolume", () => {
  it("agrupa por dia de CALENDARIO no fuso de Brasilia (nao UTC) e soma imagens/tokens", () => {
    const volume = buildDailyVolume([
      { updatedAt: new Date("2026-09-02T10:00:00Z"), tokensTotal: 100 },
      { updatedAt: new Date("2026-09-02T20:00:00Z"), tokensTotal: 200 },
      // 01h UTC de 03/09 ainda e 22h BRT de 02/09 - tem que cair no dia anterior.
      { updatedAt: new Date("2026-09-03T01:00:00Z"), tokensTotal: null },
      // 03h UTC de 03/09 e exatamente 00h BRT de 03/09 - primeiro instante do dia seguinte.
      { updatedAt: new Date("2026-09-03T03:00:00Z"), tokensTotal: 50 },
    ]);
    expect(volume).toEqual([
      { day: "2026-09-02", imagens: 3, tokens: 300 },
      { day: "2026-09-03", imagens: 1, tokens: 50 },
    ]);
  });
});
