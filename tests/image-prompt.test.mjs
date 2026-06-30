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

  it("injeta a copy travada do diretor de arte quando ha brief", () => {
    const p = buildPrompt(img2, {
      title: "X", desc: "y", target: "openai",
      artDirection: { cor_destaque: { nome: "Azul", hex: "#0055FF" }, img2_specs: { headline: "Economize energia" } },
    });
    expect(p).toContain("Economize energia");
    expect(p).toContain("#0055FF");
  });
});
