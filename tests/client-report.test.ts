import { describe, it, expect } from "vitest";
import { buildClientReportRow, sumClientReport } from "@/lib/client-report";
import type { ClientUsage } from "@/lib/client-account-db";

const usage: ClientUsage = {
  state: "ativa",
  totalCredits: 100,
  consumed: 10,
  balance: 90,
  validUntil: new Date(),
  limitReachedAt: null,
  graceUntil: null,
  accountId: "acc1",
  accountName: "Cliente X",
  reserved: 5,
  importAvailable: 85,
};

describe("buildClientReportRow", () => {
  it("margem = receita - custo em BRL; pct sobre a receita", () => {
    const row = buildClientReportRow({ usage, costUsd: 100, revenueBrl: 1497, brlPerUsd: 5.5 });
    expect(row.costBrl).toBeCloseTo(550);
    expect(row.marginBrl).toBeCloseTo(947);
    expect(row.marginPct).toBeCloseTo(63.3, 1);
  });

  it("sem receita registrada: marginPct null (nao divide por zero)", () => {
    const row = buildClientReportRow({ usage, costUsd: 100, revenueBrl: 0, brlPerUsd: 5.5 });
    expect(row.marginPct).toBeNull();
    expect(row.marginBrl).toBeCloseTo(-550);
  });
});

describe("sumClientReport", () => {
  it("totaliza custo/receita/margem e recalcula o pct sobre a receita total", () => {
    const rows = [
      buildClientReportRow({ usage, costUsd: 100, revenueBrl: 1497, brlPerUsd: 5.5 }),
      buildClientReportRow({ usage, costUsd: 20, revenueBrl: 500, brlPerUsd: 5.5 }),
    ];
    const total = sumClientReport(rows);
    expect(total.costUsd).toBeCloseTo(120);
    expect(total.costBrl).toBeCloseTo(660);
    expect(total.revenueBrl).toBeCloseTo(1997);
    expect(total.marginBrl).toBeCloseTo(1337);
    // pct do TOTAL, nao media dos pcts das linhas
    expect(total.marginPct).toBeCloseTo((1337 / 1997) * 100, 5);
    expect(total.totalCredits).toBe(200);
    expect(total.consumed).toBe(20);
  });

  it("sem receita em nenhuma linha: pct total null", () => {
    const rows = [buildClientReportRow({ usage, costUsd: 100, revenueBrl: 0, brlPerUsd: 5.5 })];
    expect(sumClientReport(rows).marginPct).toBeNull();
  });
});
