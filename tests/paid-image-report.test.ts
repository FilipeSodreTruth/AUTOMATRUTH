import { describe, it, expect } from "vitest";
import { summarizePaid, groupPaid, groupPaidByPeriod, bucketKeyBrt, type PaidLogEntry } from "@/lib/paid-image-report";

const row = (over: Partial<PaidLogEntry>): PaidLogEntry => ({
  teamId: "t1", teamName: "gods", userId: "u1", userEmail: "a@x.com",
  projectId: "p1", projectName: "Projeto A", productReviewId: "pr1",
  createdAt: new Date("2026-08-19T15:00:00Z"),
  costUsd: 0.05, ...over,
});

describe("summarizePaid", () => {
  it("soma imagens e custo, calcula a media", () => {
    const s = summarizePaid([row({}), row({ costUsd: 0.15 })]);
    expect(s.images).toBe(2);
    expect(s.costUsd).toBeCloseTo(0.2);
    expect(s.avgUsd).toBeCloseTo(0.1);
  });

  it("conta projeto e produto DISTINTO, nao chamada", () => {
    // mesmo produto gerando os 2 cards = 1 produto, 2 imagens
    const s = summarizePaid([
      row({ productReviewId: "pr1", costUsd: 0.06 }),
      row({ productReviewId: "pr1", costUsd: 0.06 }),
      row({ productReviewId: "pr2", projectId: "p2", costUsd: 0.06 }),
    ]);
    expect(s.images).toBe(3);
    expect(s.produtos).toBe(2);
    expect(s.projetos).toBe(2);
    expect(s.usdPorProduto).toBeCloseTo(0.09);
  });

  it("vazio: tudo zero (sem divisao por zero)", () => {
    expect(summarizePaid([])).toEqual({ images: 0, costUsd: 0, avgUsd: 0, projetos: 0, produtos: 0, usdPorProduto: 0 });
  });
});

describe("groupPaid", () => {
  const rows = [
    row({}),
    row({ costUsd: 0.15 }),
    row({ teamId: "t2", teamName: "titans", userId: "u2", userEmail: "b@x.com", costUsd: 0.5 }),
    row({ teamId: null, teamName: null, userId: null, userEmail: null, costUsd: 0.01 }),
  ];

  it("por time: agrupa, calcula media e ordena por custo desc", () => {
    const g = groupPaid(rows, "team");
    expect(g.map((r) => r.label)).toEqual(["titans", "gods", "(sem time)"]);
    expect(g[1]).toMatchObject({ images: 2 });
    expect(g[1].costUsd).toBeCloseTo(0.2);
    expect(g[1].avgUsd).toBeCloseTo(0.1);
  });

  it("por usuario: usa o email como label e agrupa nulos em (sem usuario)", () => {
    const g = groupPaid(rows, "user");
    expect(g.map((r) => r.label)).toEqual(["b@x.com", "a@x.com", "(sem usuario)"]);
  });
});

describe("groupPaid por projeto", () => {
  it("agrupa pelo projeto e cai no rotulo vazio quando nao tem", () => {
    const g = groupPaid([
      row({}),
      row({ projectId: "p2", projectName: "Projeto B", costUsd: 0.2 }),
      row({ projectId: null, projectName: null }),
    ], "project");
    expect(g.map((x) => x.label)).toEqual(["Projeto B", "Projeto A", "(sem projeto)"]);
    expect(g[0].costUsd).toBeCloseTo(0.2);
  });
});

describe("bucketKeyBrt", () => {
  // 24/08 00:30 UTC = 23/08 21:30 em Brasilia. Sem o ajuste de fuso o lote da noite
  // cairia no dia seguinte (foi o que confundiu a conferencia com o painel da OpenAI).
  it("lote da noite fica no dia de Brasilia, nao no dia UTC", () => {
    expect(bucketKeyBrt(new Date("2026-08-24T00:30:00Z"), "day")).toBe("2026-08-23");
  });

  it("semana comeca na segunda", () => {
    // 19/08/2026 e uma quarta; a segunda dessa semana e 17/08.
    expect(bucketKeyBrt(new Date("2026-08-19T15:00:00Z"), "week")).toBe("2026-08-17");
  });

  it("mes usa o mes de Brasilia", () => {
    expect(bucketKeyBrt(new Date("2026-09-01T01:00:00Z"), "month")).toBe("2026-08");
  });
});

describe("groupPaidByPeriod", () => {
  it("soma por dia, mais recente primeiro, sem inventar dia vazio", () => {
    const s = groupPaidByPeriod([
      row({ createdAt: new Date("2026-08-19T15:00:00Z") }),
      row({ createdAt: new Date("2026-08-19T18:00:00Z"), costUsd: 0.07 }),
      row({ createdAt: new Date("2026-08-21T12:00:00Z"), costUsd: 0.10 }),
    ], "day");
    expect(s.map((x) => x.key)).toEqual(["2026-08-21", "2026-08-19"]);
    expect(s[1].images).toBe(2);
    expect(s[1].costUsd).toBeCloseTo(0.12);
    expect(s[0].label).toBe("21/08");
  });
});
