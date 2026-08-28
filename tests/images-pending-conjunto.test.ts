import { describe, expect, it } from "vitest";
import { enginesOf, imageSetOf, roboSlots } from "@/lib/image-sets";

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

// O furo que a revisao pegou: a rota cruzava o universo do conjunto (motor) com
// requestedSlots (papel). Como os lancadores do operador chamam com
// `--roles photographic`, 3-avaliacoes (papel "text", motor "robo" no conjunto
// roupa) ficava fora dos dois motores e o produto travava em 3/4 imagens.
describe("filtro de papel x motor (o que a rota realmente entrega ao robo)", () => {
  // Espelha a linha da rota: universo do conjunto x filtro pedido na query.
  const universoDoRobo = (imageSet: string, roles?: string | null, slots?: string | null) => {
    const conjunto = imageSetOf({ imageSet, owner: { clientAccountId: null } });
    const permitidos = new Set(roboSlots(conjunto, roles, slots));
    return enginesOf(conjunto, "robo").filter((s) => permitidos.has(s));
  };

  it("roupa com roles=photographic ainda entrega 3-avaliacoes ao robo", () => {
    expect(universoDoRobo("roupa", "photographic")).toEqual(["1-fundo-branco", "3-avaliacoes"]);
  });

  it("padrao com roles=photographic continua como sempre foi", () => {
    expect(universoDoRobo("padrao", "photographic")).toEqual(["1-fundo-branco", "4-ambientada"]);
  });

  it("padrao com roles=text nao entrega nada ao robo (compat)", () => {
    expect(universoDoRobo("padrao", "text")).toEqual([]);
  });

  it("slots= explicito e respeitado em qualquer conjunto", () => {
    expect(universoDoRobo("roupa", "photographic", "1-fundo-branco")).toEqual(["1-fundo-branco"]);
    expect(universoDoRobo("padrao", null, "4-ambientada")).toEqual(["4-ambientada"]);
  });
});
