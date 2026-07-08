import { describe, it, expect, vi, beforeEach } from "vitest";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { paidImageLog: { create } } }));

import { buildPaidImageLog, recordPaidImage } from "@/lib/paid-image-log";

beforeEach(() => { create.mockReset(); });

describe("buildPaidImageLog", () => {
  it("desnormaliza o time em teamId/teamName/keyEnvVar", () => {
    const data = buildPaidImageLog({
      slot: "2-especificacoes", model: "gpt-image-1.5", quality: "medium", costUsd: 0.046,
      team: { id: "t1", name: "gods", keyEnvVar: "TEAM_1_KEY" },
    });
    expect(data).toMatchObject({ teamId: "t1", teamName: "gods", keyEnvVar: "TEAM_1_KEY", source: "worker" });
  });

  it("sem time: campos de time nulos e defaults preenchidos", () => {
    const data = buildPaidImageLog({ slot: "3-avaliacoes", model: "m", quality: "q", costUsd: 0.01 });
    expect(data).toMatchObject({ teamId: null, teamName: null, keyEnvVar: null, backfillKey: null, userId: null });
    expect(data).not.toHaveProperty("createdAt");
  });

  it("backfill: propaga source, backfillKey e createdAt historico", () => {
    const when = new Date("2026-06-01T12:00:00Z");
    const data = buildPaidImageLog({
      source: "backfill", backfillKey: "img_123", slot: "2-especificacoes",
      model: "gpt-image-1.5", quality: "medium", costUsd: 0.046, createdAt: when,
      tokens: { total: 5000, input: 1000, output: 4000 },
    });
    expect(data).toMatchObject({ source: "backfill", backfillKey: "img_123", createdAt: when, tokensTotal: 5000, tokensInput: 1000, tokensOutput: 4000 });
  });
});

describe("recordPaidImage", () => {
  it("grava via prisma.paidImageLog.create", async () => {
    create.mockResolvedValue({ id: "x" });
    await recordPaidImage({ slot: "2-especificacoes", model: "m", quality: "q", costUsd: 0.05 });
    expect(create).toHaveBeenCalledTimes(1);
    expect(create.mock.calls[0][0].data).toMatchObject({ slot: "2-especificacoes", costUsd: 0.05 });
  });

  it("NUNCA lanca se o banco falhar (a chamada paga ja aconteceu)", async () => {
    create.mockRejectedValue(new Error("db down"));
    await expect(
      recordPaidImage({ slot: "2-especificacoes", model: "m", quality: "q", costUsd: 0.05 })
    ).resolves.toBeUndefined();
  });
});
