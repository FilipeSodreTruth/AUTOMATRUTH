import { describe, it, expect } from "vitest";
import { buildCodexUsageRows, buildDailyVolume, buildProjectSpend } from "@/lib/codex-usage-report";

describe("buildCodexUsageRows", () => {
  it("classifica estado por percentual e ordena do mais critico pro mais folgado", () => {
    const rows = buildCodexUsageRows(
      [
        { id: "u-ok", planType: "plus", primaryPercent: 10, primaryWindowMin: 10080, primaryResetsAt: null, updatedAt: new Date() },
        { id: "u-critico", planType: "prolite", primaryPercent: 90, primaryWindowMin: 10080, primaryResetsAt: null, updatedAt: new Date() },
        { id: "u-atencao", planType: "prolite", primaryPercent: 70, primaryWindowMin: 10080, primaryResetsAt: null, updatedAt: new Date() },
      ],
      new Map([
        ["u-ok", { name: "Ok", email: "ok@x.com" }],
        ["u-critico", { name: "Critico", email: "critico@x.com" }],
        ["u-atencao", { name: "Atencao", email: "atencao@x.com" }],
      ])
    );
    expect(rows.map((r) => r.id)).toEqual(["u-critico", "u-atencao", "u-ok"]);
    expect(rows.map((r) => r.estado)).toEqual(["critico", "atencao", "ok"]);
  });

  it("usuario sem cadastro (deletado) ainda aparece, so sem nome/email", () => {
    const rows = buildCodexUsageRows(
      [{ id: "u-orfao", planType: null, primaryPercent: 5, primaryWindowMin: 10080, primaryResetsAt: null, updatedAt: new Date() }],
      new Map()
    );
    expect(rows[0]).toMatchObject({ id: "u-orfao", email: null, appLoginEmail: null, estado: "ok", identidadeReal: false });
  });

  // Achado real (2026-09-03): tentamos AGRUPAR linhas que coincidiam no
  // resetsAt (mesma janela = provavel mesma assinatura) e o dono confirmou que
  // deu ERRADO - agrupou gente que nao compartilha conta e nao agrupou quem
  // compartilha de verdade. Substituido por identidade REAL (email da conta
  // Codex, lido pelo robo em auth.json - ver readCodexAccountIdentity em
  // scripts/codex-image-lib.mjs): quando o id JA e esse email, a linha e
  // marcada identidadeReal=true e mostra so o email, sem depender de
  // coincidencia nenhuma.
  it("id em formato de email = identidade REAL (veio do robo atualizado), sem agrupar nada", () => {
    const rows = buildCodexUsageRows(
      [
        { id: "suporte@truthcommerce.com.br", planType: "prolite", primaryPercent: 33, primaryWindowMin: 10080, primaryResetsAt: new Date(), updatedAt: new Date() },
        { id: "u-app-login-antigo", planType: "prolite", primaryPercent: 89, primaryWindowMin: 10080, primaryResetsAt: new Date(), updatedAt: new Date() },
      ],
      new Map([["u-app-login-antigo", { email: "lacerda.truthcommerce@gmail.com" }]])
    );
    const real = rows.find((r) => r.id === "suporte@truthcommerce.com.br")!;
    expect(real.identidadeReal).toBe(true);
    expect(real.email).toBe("suporte@truthcommerce.com.br");
    expect(real.appLoginEmail).toBeNull();

    // Pedido do dono, 2026-09-04: `email` (a coluna "Conta") SO vem do robo -
    // login do app fica num campo separado (appLoginEmail), nunca no lugar que
    // parece uma conta Codex de verdade.
    const palpite = rows.find((r) => r.id === "u-app-login-antigo")!;
    expect(palpite.identidadeReal).toBe(false);
    expect(palpite.email).toBeNull();
    expect(palpite.appLoginEmail).toBe("lacerda.truthcommerce@gmail.com");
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
