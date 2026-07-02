import { describe, it, expect } from "vitest";
import { IMAGE_SET, buildPrompt } from "../scripts/image-prompt.mjs";

const img2 = IMAGE_SET.find((i) => i.key === "2-especificacoes");

describe("buildPrompt", () => {
  it("mantem o conjunto de 4 slots", () => {
    expect(IMAGE_SET.map((i) => i.key)).toEqual([
      "1-fundo-branco", "2-especificacoes", "3-avaliacoes", "4-ambientada",
    ]);
  });

  it("target codex (default) inclui a regra do $imagegen", () => {
    const p = buildPrompt(img2, { title: "X", desc: "y" });
    expect(p).toContain("$imagegen");
  });

  it("target openai omite a regra do $imagegen", () => {
    const p = buildPrompt(img2, { title: "X", desc: "y", target: "openai" });
    expect(p).not.toContain("$imagegen");
    expect(p).not.toContain("NAO rode comandos de shell");
  });

  it("openai card-2 hasBrief sceneOnly: paleta presente, copy da headline NAO injetada (cena-only)", () => {
    const p = buildPrompt(img2, {
      title: "X", desc: "y", target: "openai", sceneOnly: true,
      artDirection: { cor_destaque: { nome: "Azul", hex: "#0055FF" }, img2_specs: { headline: "Economize energia" } },
    });
    // Paleta (IDENTIDADE VISUAL FIXA) deve permanecer — a cena precisa das cores
    expect(p).toContain("#0055FF");
    // Copy de headline NAO deve aparecer — texto sera adicionado por codigo
    expect(p.toLowerCase()).not.toContain("economize energia");
    expect(p.toLowerCase()).not.toContain("copy desta imagem");
  });

  it("codex card-2 hasBrief: copy da headline injetada normalmente (sem regressao)", () => {
    const p = buildPrompt(img2, {
      title: "X", desc: "y", target: "codex",
      artDirection: { cor_destaque: { nome: "Azul", hex: "#0055FF" }, img2_specs: { headline: "Economize energia" } },
    });
    expect(p).toContain("Economize energia");
    expect(p).toContain("#0055FF");
  });
});
