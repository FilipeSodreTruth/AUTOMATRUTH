import { describe, expect, it } from "vitest";
import { copySemAcento } from "../lib/image-art-direction";

// Casos reais do comparativo de 2026-09-23 (GLM 5.3 Flash no diretor de arte).
describe("copySemAcento", () => {
  it("acusa -cao/-sao sem cedilha e til nos campos que viram texto na imagem", () => {
    const ad = {
      img2_specs: { headline: "Trava firme, libera suas maos", itens: [{ titulo: "Ajuste de precisao", descricao: "Liberacao rapida" }] },
      img3_avaliacoes: { cards: [{ texto: "Ajuda na coordenacao" }] },
    };
    expect(copySemAcento(ad)).toEqual(["precisao", "Liberacao", "coordenacao"]);
  });

  it("copy acentuada passa limpa, e palavra que se escreve sem acento nao conta", () => {
    const ad = {
      img2_specs: { headline: "Precisão e praticidade para os pais", itens: [{ titulo: "Liberação rápida", descricao: "Coordenação motora" }] },
    };
    expect(copySemAcento(ad)).toEqual([]);
  });

  it("campo fora da imagem (tema, persona) nao conta", () => {
    expect(copySemAcento({ tema_mundo: "cozinha com decoracao", persona: "quem busca praticidade e organizacao" })).toEqual([]);
  });
});
