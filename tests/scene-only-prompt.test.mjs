import { describe, it, expect } from "vitest";
import { buildPrompt, IMAGE_SET } from "../scripts/image-prompt.mjs";

const img2 = IMAGE_SET.find((i) => i.key === "2-especificacoes");

describe("prompt cena-only (openai, cards 2/3)", () => {
  it("openai: sem texto e sem os COPY_HINT", () => {
    const p = buildPrompt(img2, { title: "Faca", desc: "x", imageCount: 1, target: "openai" });
    expect(p.toLowerCase()).toContain("sem texto");
    expect(p).not.toContain("headline");         // COPY_HINT some
    expect(p).not.toContain("5 a 7 itens");
  });
  it("codex: mantém o comportamento antigo (com layout de texto)", () => {
    const p = buildPrompt(img2, { title: "Faca", desc: "x", imageCount: 1, target: "codex" });
    expect(p).toContain("especificacoes");
  });
  it("openai hasBrief card-2: cabecalho nao contem 'infografico'", () => {
    const p = buildPrompt(img2, { title: "Faca", desc: "x", imageCount: 1, target: "openai", artDirection: { cor_destaque: { nome: "azul", hex: "#00f" } } });
    expect(p.toLowerCase()).not.toContain("infografico");
  });
});
