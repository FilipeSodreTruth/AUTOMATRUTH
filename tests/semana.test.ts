import { describe, it, expect } from "vitest";
import { inicioSemanaBrt, janelaDoMes, mesAnterior, mesSeguinte, semanaAnterior, semanasDoMes } from "@/lib/semana";

// Datas em UTC; a semana e de segunda a domingo NO FUSO DE BRASILIA (UTC-3).
const t = (iso: string) => new Date(iso);

describe("inicioSemanaBrt", () => {
  it("quarta 19/08/2026 cai na semana que comeca segunda 17/08", () => {
    // segunda 17/08 00:00 BRT = 17/08 03:00 UTC
    expect(inicioSemanaBrt(t("2026-08-19T15:00:00Z"))).toEqual(t("2026-08-17T03:00:00Z"));
  });

  it("segunda 00:30 BRT ja e a propria semana, nao a anterior", () => {
    expect(inicioSemanaBrt(t("2026-08-17T03:30:00Z"))).toEqual(t("2026-08-17T03:00:00Z"));
  });

  it("domingo a noite ainda pertence a semana que comecou na segunda", () => {
    // domingo 23/08 22:00 BRT = 24/08 01:00 UTC
    expect(inicioSemanaBrt(t("2026-08-24T01:00:00Z"))).toEqual(t("2026-08-17T03:00:00Z"));
  });

  it("o pulo do fuso: 24/08 00:30 UTC e domingo 23 em Brasilia, semana de 17", () => {
    expect(inicioSemanaBrt(t("2026-08-24T00:30:00Z"))).toEqual(t("2026-08-17T03:00:00Z"));
    // ja 24/08 03:30 UTC e segunda 24 em Brasilia -> semana nova
    expect(inicioSemanaBrt(t("2026-08-24T03:30:00Z"))).toEqual(t("2026-08-24T03:00:00Z"));
  });
});

describe("semanasDoMes", () => {
  const semanas = semanasDoMes(2026, 8); // agosto/2026: dia 1 e sabado

  it("comeca na segunda ANTERIOR ao dia 1 (semana de calendario nao se corta)", () => {
    expect(semanas[0].de).toEqual(t("2026-07-27T03:00:00Z"));
    expect(semanas[0].numero).toBe(1);
  });

  it("cada semana tem exatamente 7 dias e emenda na proxima", () => {
    for (let i = 0; i < semanas.length; i++) {
      expect(semanas[i].ate.getTime() - semanas[i].de.getTime()).toBe(7 * 86_400_000);
      if (i > 0) expect(semanas[i].de).toEqual(semanas[i - 1].ate);
    }
  });

  it("cobre o mes inteiro e nao passa muito dele", () => {
    const ultimo = semanas[semanas.length - 1];
    expect(semanas[0].de <= t("2026-08-01T03:00:00Z")).toBe(true);
    expect(ultimo.ate >= t("2026-08-31T03:00:00Z")).toBe(true);
  });

  it("rotula com dia/mes de segunda a domingo", () => {
    const s = semanas.find((x) => x.chave === "2026-08-17")!;
    expect(s.rotulo).toBe("17/08–23/08");
  });

  it("janeiro nao quebra na virada de ano", () => {
    const jan = semanasDoMes(2026, 1);
    expect(jan[0].de.getUTCFullYear()).toBe(2025); // comeca em dezembro
    expect(jan.length).toBeGreaterThanOrEqual(4);
  });
});

describe("janelaDoMes e navegacao", () => {
  it("mes vai do dia 1 00:00 BRT ao dia 1 do mes seguinte", () => {
    expect(janelaDoMes(2026, 8)).toEqual({ de: t("2026-08-01T03:00:00Z"), ate: t("2026-09-01T03:00:00Z") });
  });

  it("vira o ano nos dois sentidos", () => {
    expect(mesAnterior(2026, 1)).toEqual({ ano: 2025, mes: 12 });
    expect(mesSeguinte(2026, 12)).toEqual({ ano: 2027, mes: 1 });
  });

  it("semana anterior e a de 7 dias antes, colada nesta", () => {
    const s = semanasDoMes(2026, 8).find((x) => x.chave === "2026-08-17")!;
    const ant = semanaAnterior(s);
    expect(ant.ate).toEqual(s.de);
    expect(ant.de).toEqual(t("2026-08-10T03:00:00Z"));
  });
});
