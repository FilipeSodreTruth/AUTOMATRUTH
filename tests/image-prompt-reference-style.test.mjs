import { describe, it, expect } from "vitest";
import { buildReferenceStylePrompt } from "../scripts/image-prompt.mjs";

describe("buildReferenceStylePrompt", () => {
  it("inclui o briefing de estilo extraido", () => {
    const p = buildReferenceStylePrompt({ styleBrief: "Icones circulares numerados ao redor da imagem central.", title: "X", desc: "y" });
    expect(p).toContain("Icones circulares numerados ao redor da imagem central.");
  });

  it("usa a paleta da direcao de arte do produto, nao da referencia", () => {
    const p = buildReferenceStylePrompt({
      styleBrief: "Layout em grade 2x2.",
      title: "X",
      desc: "y",
      artDirection: { cor_destaque: { nome: "Azul", hex: "#0055FF" }, tema_mundo: "tech limpo" },
    });
    expect(p).toContain("#0055FF");
    expect(p).toContain("tech limpo");
  });

  it("inclui o bloco de correcao quando ha rejeicao anterior", () => {
    const p = buildReferenceStylePrompt({ styleBrief: "x", title: "X", desc: "y", correction: "cor errada" });
    expect(p).toContain("CORRECAO PEDIDA PELO REVISOR");
    expect(p).toContain("cor errada");
  });

  it("nunca inclui a regra do $imagegen (target openai implicito)", () => {
    const p = buildReferenceStylePrompt({ styleBrief: "x", title: "X", desc: "y" });
    expect(p).not.toContain("$imagegen");
  });

  it("mantem os guarda-corpos de preco/promocao (FORBIDDEN_COPY)", () => {
    const p = buildReferenceStylePrompt({ styleBrief: "x", title: "X", desc: "y" });
    expect(p).toContain("Proibido em qualquer texto/elemento da imagem");
  });
});
