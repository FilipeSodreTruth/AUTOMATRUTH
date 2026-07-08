import { describe, it, expect } from "vitest";
import { summarizePaid, groupPaid, type PaidLogEntry } from "@/lib/paid-image-report";

const row = (over: Partial<PaidLogEntry>): PaidLogEntry => ({
  teamId: "t1", teamName: "gods", userId: "u1", userEmail: "a@x.com", costUsd: 0.05, ...over,
});

describe("summarizePaid", () => {
  it("soma imagens e custo, calcula a media", () => {
    const s = summarizePaid([row({}), row({ costUsd: 0.15 })]);
    expect(s.images).toBe(2);
    expect(s.costUsd).toBeCloseTo(0.2);
    expect(s.avgUsd).toBeCloseTo(0.1);
  });

  it("vazio: tudo zero (sem divisao por zero)", () => {
    expect(summarizePaid([])).toEqual({ images: 0, costUsd: 0, avgUsd: 0 });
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
