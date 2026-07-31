import { describe, it, expect } from "vitest";
import { computeAccountStatus, GRACE_DAYS } from "@/lib/client-credits";

const DAY = 24 * 60 * 60 * 1000;
const base = new Date("2026-07-01T12:00:00Z");
const grant = (credits: number, accessDays: number, createdAt = base) => ({ credits, accessDays, createdAt });

describe("computeAccountStatus", () => {
  it("sem grants: bloqueada", () => {
    const s = computeAccountStatus({ grants: [], consumed: 0, lastConsumptionAt: null, suspendedAt: null, now: base });
    expect(s.state).toBe("bloqueada");
    expect(s.validUntil).toBeNull();
  });

  it("com saldo e dentro do prazo: ativa", () => {
    const s = computeAccountStatus({ grants: [grant(100, 30)], consumed: 10, lastConsumptionAt: new Date(base.getTime() + DAY), suspendedAt: null, now: new Date(base.getTime() + 5 * DAY) });
    expect(s.state).toBe("ativa");
    expect(s.balance).toBe(90);
    expect(s.validUntil).toEqual(new Date(base.getTime() + 30 * DAY));
  });

  it("prazo vencido ha 1 dia: grace ate vencimento + GRACE_DAYS", () => {
    const s = computeAccountStatus({ grants: [grant(100, 30)], consumed: 10, lastConsumptionAt: new Date(base.getTime() + DAY), suspendedAt: null, now: new Date(base.getTime() + 31 * DAY) });
    expect(s.state).toBe("grace");
    expect(s.graceUntil).toEqual(new Date(base.getTime() + (30 + GRACE_DAYS) * DAY));
  });

  it("prazo vencido ha mais de GRACE_DAYS: bloqueada", () => {
    const s = computeAccountStatus({ grants: [grant(100, 30)], consumed: 10, lastConsumptionAt: null, suspendedAt: null, now: new Date(base.getTime() + (30 + GRACE_DAYS + 1) * DAY) });
    expect(s.state).toBe("bloqueada");
  });

  it("saldo zerado dentro do prazo: grace a partir do consumo que zerou", () => {
    const zerou = new Date(base.getTime() + 10 * DAY);
    const s = computeAccountStatus({ grants: [grant(100, 30)], consumed: 100, lastConsumptionAt: zerou, suspendedAt: null, now: new Date(base.getTime() + 12 * DAY) });
    expect(s.state).toBe("grace");
    expect(s.balance).toBe(0);
    expect(s.limitReachedAt).toEqual(zerou);
    expect(s.graceUntil).toEqual(new Date(zerou.getTime() + GRACE_DAYS * DAY));
  });

  it("renovacao durante o grace reativa: saldo soma e prazo conta do novo grant", () => {
    const renova = new Date(base.getTime() + 35 * DAY);
    const s = computeAccountStatus({ grants: [grant(100, 30), grant(100, 30, renova)], consumed: 100, lastConsumptionAt: new Date(base.getTime() + 20 * DAY), suspendedAt: null, now: new Date(renova.getTime() + DAY) });
    expect(s.state).toBe("ativa");
    expect(s.totalCredits).toBe(200);
    expect(s.balance).toBe(100);
    expect(s.validUntil).toEqual(new Date(renova.getTime() + 30 * DAY));
  });

  it("consumo alem do contratado (overshoot): balance nunca negativo, estado grace", () => {
    const zerou = new Date(base.getTime() + 10 * DAY);
    const s = computeAccountStatus({ grants: [grant(100, 30)], consumed: 103, lastConsumptionAt: zerou, suspendedAt: null, now: new Date(zerou.getTime() + DAY) });
    expect(s.balance).toBe(0);
    expect(s.state).toBe("grace");
  });

  it("suspendedAt: bloqueada mesmo com saldo e prazo", () => {
    const s = computeAccountStatus({ grants: [grant(100, 30)], consumed: 0, lastConsumptionAt: null, suspendedAt: base, now: new Date(base.getTime() + DAY) });
    expect(s.state).toBe("bloqueada");
  });

  it("prazo vence antes do saldo zerar: limitReachedAt = vencimento (o mais cedo)", () => {
    const zerou = new Date(base.getTime() + 40 * DAY);
    const s = computeAccountStatus({ grants: [grant(100, 30)], consumed: 100, lastConsumptionAt: zerou, suspendedAt: null, now: new Date(base.getTime() + 41 * DAY) });
    expect(s.limitReachedAt).toEqual(new Date(base.getTime() + 30 * DAY));
  });
});
