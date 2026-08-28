import { describe, expect, it } from "vitest";
import { enginesOf, imageSetOf } from "@/lib/image-sets";

// A rota /api/images/pending monta os slots faltantes cruzando o que ja existe
// no produto com o universo do conjunto. Este teste fixa a REGRA de universo,
// que e o que a Fase 2 muda; o resto da rota (portoes, stale, referencias) ja
// tem cobertura propria.
describe("universo de slots do robo por conjunto", () => {
  it("projeto padrao: robo gera fundo branco e ambientada", () => {
    const conjunto = imageSetOf({ imageSet: "padrao", owner: { clientAccountId: null } });
    expect(enginesOf(conjunto, "robo")).toEqual(["1-fundo-branco", "4-ambientada"]);
  });

  it("projeto roupa: robo gera fundo branco e prova social; a ambientada vira paga", () => {
    const conjunto = imageSetOf({ imageSet: "roupa", owner: { clientAccountId: null } });
    expect(enginesOf(conjunto, "robo")).toEqual(["1-fundo-branco", "3-avaliacoes"]);
    expect(enginesOf(conjunto, "robo")).not.toContain("4-ambientada");
  });

  it("projeto de conta cliente marcado como roupa cai no universo padrao", () => {
    const conjunto = imageSetOf({ imageSet: "roupa", owner: { clientAccountId: "acc1" } });
    expect(enginesOf(conjunto, "robo")).toEqual(["1-fundo-branco", "4-ambientada"]);
  });
});
