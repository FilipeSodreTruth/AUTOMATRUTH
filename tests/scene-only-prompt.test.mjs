import { describe, it, expect } from "vitest";
import { buildPrompt, IMAGE_SET } from "../scripts/image-prompt.mjs";

const img2 = IMAGE_SET.find((i) => i.key === "2-especificacoes");
const img3 = IMAGE_SET.find((i) => i.key === "3-avaliacoes");

// Cena-only agora e OPT-IN (sceneOnly: true) — usado quando TEXT_CARD_MODE=composite.
describe("prompt cena-only (openai, cards 2/3, sceneOnly:true)", () => {
  it("openai: sem texto e sem os COPY_HINT", () => {
    const p = buildPrompt(img2, { title: "Faca", desc: "x", imageCount: 1, target: "openai", sceneOnly: true });
    expect(p.toLowerCase()).toContain("sem texto");
    expect(p.toLowerCase()).not.toContain("headline");         // COPY_HINT some
    expect(p.toLowerCase()).not.toContain("5 a 7 itens");
  });

  it("codex: mantém o comportamento antigo (com layout de texto)", () => {
    const p = buildPrompt(img2, { title: "Faca", desc: "x", imageCount: 1, target: "codex" });
    expect(p).toContain("especificacoes");
  });

  it("openai hasBrief card-2: cabecalho nao contem 'infografico'", () => {
    const p = buildPrompt(img2, { title: "Faca", desc: "x", imageCount: 1, target: "openai", sceneOnly: true, artDirection: { cor_destaque: { nome: "azul", hex: "#00f" } } });
    expect(p.toLowerCase()).not.toContain("infografico");
  });

  it("openai hasBrief card-2: nao contem copy nem modelo JSON (cena-only)", () => {
    const p = buildPrompt(img2, {
      title: "Produto X",
      desc: "descricao do produto",
      imageCount: 1,
      target: "openai",
      sceneOnly: true,
      artDirection: {
        cor_destaque: { hex: "#0ea5e9" },
        img2_specs: {
          headline: "Corta melhor",
          itens: [{ titulo: "Lamina em aco" }],
        },
      },
    });
    const pl = p.toLowerCase();
    expect(pl).not.toContain("copy desta imagem");
    expect(pl).not.toContain("corta melhor");
    expect(pl).not.toContain("especificacao exata");
  });

  it("openai hasBrief card-3: nao contem copy de avaliacoes nem modelo JSON (cena-only)", () => {
    const p = buildPrompt(img3, {
      title: "Produto Y",
      desc: "descricao do produto",
      imageCount: 1,
      target: "openai",
      sceneOnly: true,
      artDirection: {
        cor_destaque: { hex: "#0ea5e9" },
        img3_avaliacoes: {
          headline: "Quem comprou recomenda",
          cards: [{ iniciais: "M.S.", texto: "Produto otimo!" }],
        },
      },
    });
    const pl = p.toLowerCase();
    expect(pl).not.toContain("copy desta imagem");
    expect(pl).not.toContain("quem comprou recomenda");
    expect(pl).not.toContain("especificacao exata");
  });

  it("codex hasBrief card-2: copy E modelo JSON presentes (sem regressao)", () => {
    const p = buildPrompt(img2, {
      title: "Produto Codex",
      desc: "descricao",
      imageCount: 1,
      target: "codex",
      artDirection: {
        cor_destaque: { hex: "#ff0000" },
        img2_specs: {
          headline: "Titulo Real",
          itens: [{ titulo: "Item A", descricao: "Desc A" }],
        },
      },
    });
    const pl = p.toLowerCase();
    // copy block deve estar presente no caminho codex
    expect(pl).toContain("copy desta imagem");
    expect(pl).toContain("titulo real");
  });
});

// Modo PADRAO (ai): a IA (gpt-image-1.5) desenha o card INTEIRO com texto.
// Sem sceneOnly, o card openai 2/3 com brief volta a ter copy + grafismo.
describe("prompt modo ai (padrao, openai cards 2/3)", () => {
  it("openai hasBrief card-2 SEM sceneOnly: contem copy, headline e grafismo", () => {
    const p = buildPrompt(img2, {
      title: "Produto X",
      desc: "descricao do produto",
      imageCount: 1,
      target: "openai",
      artDirection: {
        cor_destaque: { hex: "#0ea5e9" },
        img2_specs: {
          headline: "Corta melhor",
          itens: [{ titulo: "Lamina em aco", descricao: "Fio durador" }],
        },
      },
    });
    const pl = p.toLowerCase();
    expect(pl).toContain("copy desta imagem");
    expect(pl).toContain("corta melhor");
    expect(pl).toContain("infografico"); // BRAND_STYLE presente (grafismo)
  });

  it("openai card-2 SEM sceneOnly: usa o objetivo completo (nao o cena-only)", () => {
    const p = buildPrompt(img2, { title: "Faca", desc: "x", imageCount: 1, target: "openai" });
    // objetivo completo do card 2 fala de DUAS colunas / layout de specs
    expect(p.toLowerCase()).toContain("especificacoes");
    expect(p.toLowerCase()).not.toContain("nao desenhe nada de tipografia");
  });
});
