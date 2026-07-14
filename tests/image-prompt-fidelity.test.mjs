import { describe, it, expect } from "vitest";
import { IMAGE_SET, buildPrompt, FIDELITY } from "../scripts/image-prompt.mjs";

const img2 = IMAGE_SET.find((i) => i.key === "2-especificacoes");
const img3 = IMAGE_SET.find((i) => i.key === "3-avaliacoes");

describe("fidelidade de logo/embalagem", () => {
  it("FIDELITY proibe criar/inventar logotipo e embalagem", () => {
    expect(FIDELITY).toContain("PROIBIDO");
    expect(FIDELITY.toLowerCase()).toContain("nunca invente");
    expect(FIDELITY.toLowerCase()).toContain("logotipo");
    expect(FIDELITY.toLowerCase()).toContain("embalagem");
  });

  for (const [nome, img] of [["card-2", img2], ["card-3", img3]]) {
    for (const sceneOnly of [false, true]) {
      it(`${nome} openai sceneOnly=${sceneOnly}: trava anti-logo presente, frase antiga removida`, () => {
        const p = buildPrompt(img, {
          title: "X", desc: "y", target: "openai", sceneOnly,
          artDirection: { cor_destaque: { nome: "Azul", hex: "#0055FF" } },
        });
        expect(p).toContain("PROIBIDO criar, redesenhar");
        // A frase antiga que "convidava" a desenhar logo nao pode mais existir
        expect(p).not.toContain("Use o proprio logo/marca do produto da embalagem");
      });
    }
  }
});
