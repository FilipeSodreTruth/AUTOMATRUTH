import { describe, expect, it } from "vitest";
import { IMAGE_SET, buildPrompt } from "../scripts/image-prompt.mjs";

const slot = (key) => IMAGE_SET.find((i) => i.key === key);
const brief = { cor_destaque: { hex: "#E11" }, img2_specs: { headline: "H" }, img3_avaliacoes: { headline: "H" } };
const prompt = (ad, key) => buildPrompt(slot(key), { title: "T", desc: "D", artDirection: ad, target: "openai" });

describe("angulo sem foto de referencia", () => {
  it("mantem a regra de girar a camera quando a referencia cobre o angulo", () => {
    const p = prompt(brief, "3-avaliacoes");
    expect(p).toContain("~180 graus");
    expect(p).not.toContain("ANGULO SEM REFERENCIA");
  });

  it("troca por 'varie o enquadramento' e proibe inventar a face nao fotografada", () => {
    const p = prompt({ ...brief, imagens_sem_angulo_real: [2, 3, 4] }, "3-avaliacoes");
    expect(p).toContain("ANGULO SEM REFERENCIA");
    expect(p).toContain("PROIBIDO desenhar detalhe que voce nao viu");
    expect(p).not.toContain("~180 graus");
  });

  it("marca so os slots listados - os demais seguem com a regra normal", () => {
    const p = prompt({ ...brief, imagens_sem_angulo_real: [3] }, "2-especificacoes");
    expect(p).toContain("~90 graus");
    expect(p).not.toContain("ANGULO SEM REFERENCIA");
  });

  it("sem brief (ou com lista vazia) nada muda - compat com o comportamento antigo", () => {
    expect(buildPrompt(slot("3-avaliacoes"), { title: "T", desc: "D" })).toContain("~180 graus");
    expect(prompt({ ...brief, imagens_sem_angulo_real: [] }, "3-avaliacoes")).toContain("~180 graus");
  });

  it("ignora lista malformada em vez de quebrar a geracao", () => {
    expect(prompt({ ...brief, imagens_sem_angulo_real: "3" }, "3-avaliacoes")).toContain("~180 graus");
    expect(prompt({ ...brief, imagens_sem_angulo_real: null }, "3-avaliacoes")).toContain("~180 graus");
  });
});
