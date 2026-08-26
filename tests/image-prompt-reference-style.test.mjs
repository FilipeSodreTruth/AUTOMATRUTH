import { describe, it, expect } from "vitest";
import { buildReferenceStylePrompt } from "../scripts/image-prompt.mjs";

// A foto de referencia NUNCA e anexada: o gerador recebe so o styleBrief, o texto
// que lib/image-reference-style.ts extraiu dela (e que tem proibicao de citar
// marca/logo). Estes testes protegem essa fronteira - se algum dia o prompt voltar
// a falar de "foto de estilo anexada", a garantia caiu junto.
describe("buildReferenceStylePrompt", () => {
  it("inclui o briefing de estilo extraido", () => {
    const p = buildReferenceStylePrompt({ styleBrief: "Icones circulares numerados ao redor da imagem central.", title: "X", desc: "y" });
    expect(p).toContain("Icones circulares numerados ao redor da imagem central.");
  });

  it("diz que TODA foto anexada e do proprio produto, e que o estilo veio so como texto", () => {
    const p = buildReferenceStylePrompt({ styleBrief: "x", title: "X", desc: "y", imageCount: 3 });
    expect(p).toContain("Fotos de referencia do PRODUTO anexadas: 3");
    expect(p).toContain("TODAS as fotos anexadas sao do MESMO produto");
    expect(p).toContain("nao ha foto dele anexada");
  });

  it("proibe copiar marca/logo/texto da referencia de estilo", () => {
    const p = buildReferenceStylePrompt({ styleBrief: "x", title: "X", desc: "y" });
    expect(p).toContain("NUNCA a marca, o logotipo, o texto ou o produto da referencia");
  });

  it("sem styleBrief, cai num infografico limpo em vez de inventar estilo", () => {
    const p = buildReferenceStylePrompt({ title: "X", desc: "y" });
    expect(p).toContain("sem estilo especifico");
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
    expect(p).toContain("NAO as da imagem de referencia de estilo");
  });

  it("inclui o bloco de correcao quando ha rejeicao anterior", () => {
    const p = buildReferenceStylePrompt({ styleBrief: "x", title: "X", desc: "y", correction: "cor errada" });
    expect(p).toContain("CORRECAO PEDIDA PELO REVISOR");
    expect(p).toContain("cor errada");
  });

  it("por padrao fala com o Codex (traz a regra do $imagegen); target openai nao traz", () => {
    expect(buildReferenceStylePrompt({ styleBrief: "x", title: "X", desc: "y" })).toContain("$imagegen");
    expect(buildReferenceStylePrompt({ styleBrief: "x", title: "X", desc: "y", target: "openai" })).not.toContain("$imagegen");
  });

  it("mantem os guarda-corpos de preco/promocao (FORBIDDEN_COPY)", () => {
    const p = buildReferenceStylePrompt({ styleBrief: "x", title: "X", desc: "y" });
    expect(p).toContain("Proibido em qualquer texto/elemento da imagem");
  });
});
