import { describe, it, expect, beforeEach, vi } from "vitest";
import { pickTitlePatternExamples } from "@/lib/title-pattern-reference";

describe("pickTitlePatternExamples", () => {
  it("acha match forte (varias palavras em comum, so a medida difere)", () => {
    const candidato = {
      originalName: "União Regular Flare 3/4 SAE Latão Refrigeração R410A R22",
      titleSeo: "União Flare 3/4 SAE Latão para Refrigeração R410A/R22"
    };
    const result = pickTitlePatternExamples(
      "União Regular Flare 7/8 SAE Latão Refrigeração R410A R22",
      [candidato]
    );
    expect(result).toEqual([candidato]);
  });

  it("descarta match fraco (so 1 palavra generica em comum)", () => {
    const result = pickTitlePatternExamples("Torneira Gourmet Cozinha Flexível Preta", [
      { originalName: "Copo Plástico Branco 180ml", titleSeo: "Copo Descartável Branco 180ml Gpack" }
    ]);
    expect(result).toEqual([]);
  });

  it("sem candidatos devolve lista vazia", () => {
    expect(pickTitlePatternExamples("Qualquer Produto", [])).toEqual([]);
  });

  it("nome alvo sem palavras significativas (so numeros/stopwords) devolve lista vazia", () => {
    const result = pickTitlePatternExamples("de 1/2", [
      { originalName: "Produto Qualquer XPTO", titleSeo: "Titulo XPTO" }
    ]);
    expect(result).toEqual([]);
  });

  it("filtra os abaixo do limiar e corta em 2, mantendo os mais similares primeiro", () => {
    const target = "Torneira Gourmet Cozinha Flexível Cromada";
    // score 0.8 (subconjunto exato de 4 dos 5 tokens do alvo)
    const cand1 = { originalName: "Torneira Gourmet Cozinha Flexível", titleSeo: "Torneira Gourmet Flexível para Cozinha" };
    // score 0.667 (4 tokens em comum + 1 token novo)
    const cand4 = { originalName: "Torneira Gourmet Cozinha Flexível Rosa", titleSeo: "Torneira Gourmet Flexível Rosa para Cozinha" };
    // score 0.5 exato (3 tokens em comum + 1 token novo, no limiar)
    const cand2 = { originalName: "Torneira Gourmet Cozinha Standard", titleSeo: "Torneira Gourmet Standard para Cozinha" };
    // score 0.2857 (2 tokens em comum, abaixo do limiar - descartado)
    const cand3 = { originalName: "Torneira Gourmet Bancada Standard", titleSeo: "Torneira Gourmet Bancada Standard" };

    const result = pickTitlePatternExamples(target, [cand3, cand2, cand4, cand1], 2);

    expect(result).toEqual([cand1, cand4]);
  });

  it("empate de score preserva a ordem de entrada (mais recente primeiro, por convencao do chamador)", () => {
    const target = "Torneira Gourmet Cozinha Flexível Cromada";
    const candRosa = { originalName: "Torneira Gourmet Cozinha Flexível Rosa", titleSeo: "Torneira Gourmet Flexível Rosa" };
    const candVerde = { originalName: "Torneira Gourmet Cozinha Flexível Verde", titleSeo: "Torneira Gourmet Flexível Verde" };

    const result = pickTitlePatternExamples(target, [candVerde, candRosa], 2);

    expect(result).toEqual([candVerde, candRosa]);
  });
});

const { findMany } = vi.hoisted(() => ({ findMany: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: { productReview: { findMany } } }));

// vi.mock e hoisted pelo Vitest acima de qualquer import (estatico ou dinamico)
// neste arquivo, entao o mock ja vale pro modulo abaixo de qualquer forma -
// import dinamico aqui e so pra manter o mesmo padrao usado em bling-import.test.ts.
const { findTitlePatternExamples } = await import("@/lib/title-pattern-reference");

describe("findTitlePatternExamples", () => {
  beforeEach(() => {
    findMany.mockReset();
  });

  it("sem projectId devolve lista vazia sem consultar o banco", async () => {
    const result = await findTitlePatternExamples(null, "Qualquer Produto", "self-id");
    expect(result).toEqual([]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("busca produtos do projeto excluindo variacoes e o proprio produto, filtra por titulo utilizavel", async () => {
    findMany.mockResolvedValue([
      { originalName: "União Regular Flare 3/4 SAE Latão", aiGenerations: [{ status: "ai_approved", titleSeo: "União Flare 3/4 SAE Latão" }] },
      { originalName: "União Regular Flare 5/8 SAE Latão", aiGenerations: [{ status: "ai_rejected", titleSeo: "Titulo Rejeitado" }] },
      { originalName: "União Regular Flare 1/4 SAE Latão", aiGenerations: [{ status: "ai_generated", titleSeo: "" }] },
      { originalName: "União Regular Flare 3/8 SAE Latão", aiGenerations: [] }
    ]);

    const result = await findTitlePatternExamples("proj1", "União Regular Flare 7/8 SAE Latão", "self-id");

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          projectId: "proj1",
          id: { not: "self-id" },
          OR: [
            { relationType: null },
            { relationType: { not: "variation" } }
          ],
          aiGenerations: { some: { status: { in: ["ai_generated", "ai_approved"] } } }
        }),
        take: 500
      })
    );
    // So o primeiro (aprovado, com titulo) qualifica como candidato utilizavel;
    // os outros 3 sao filtrados (rejeitado / titulo vazio / sem geracao) antes
    // mesmo de entrar na comparacao de similaridade.
    expect(result).toEqual([{ originalName: "União Regular Flare 3/4 SAE Latão", titleSeo: "União Flare 3/4 SAE Latão" }]);
  });

  it("inclui candidatos com relationType nulo (nao apenas nao-variacao)", async () => {
    findMany.mockResolvedValue([
      { originalName: "União Regular Flare 3/4 SAE Latão", aiGenerations: [{ status: "ai_approved", titleSeo: "União Flare 3/4 SAE Latão" }] }
    ]);

    await findTitlePatternExamples("proj1", "União Regular Flare 7/8 SAE Latão", "self-id");

    // Verifica que a clausula where inclui OR com relationType: null, garantindo
    // que produtos com relationType nulo nao sao silenciosamente excluidos
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          OR: [
            { relationType: null },
            { relationType: { not: "variation" } }
          ],
          aiGenerations: { some: { status: { in: ["ai_generated", "ai_approved"] } } }
        })
      })
    );
  });
});
