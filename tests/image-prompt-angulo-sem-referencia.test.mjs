import { describe, expect, it } from "vitest";
import { IMAGE_SET, buildPrompt, POSE_APOIADA } from "../scripts/image-prompt.mjs";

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

describe("deducao por reuso de referencia (rede de seguranca)", () => {
  // Caso real: 1 foto so, as 4 imagens apontando pra ela, diretor listou so a [4].
  const umaFotoSo = { ...brief, referencia_por_imagem: { "1": 1, "2": 1, "3": 1, "4": 1 }, imagens_sem_angulo_real: [4] };

  it("marca slots 2 e 3 mesmo o diretor tendo esquecido deles", () => {
    expect(prompt(umaFotoSo, "2-especificacoes")).toContain("ANGULO SEM REFERENCIA");
    expect(prompt(umaFotoSo, "3-avaliacoes")).toContain("ANGULO SEM REFERENCIA");
  });

  it("nao marca slot que tem foto propria", () => {
    const cobertos = { ...brief, referencia_por_imagem: { "1": 1, "2": 2, "3": 3, "4": 4 }, imagens_sem_angulo_real: [] };
    expect(prompt(cobertos, "2-especificacoes")).toContain("~90 graus");
    expect(prompt(cobertos, "3-avaliacoes")).toContain("~180 graus");
  });

  it("marca so o slot que repete - o primeiro a usar a foto fica com a regra normal", () => {
    const parcial = { ...brief, referencia_por_imagem: { "1": 1, "2": 2, "3": 2, "4": 1 }, imagens_sem_angulo_real: [] };
    expect(prompt(parcial, "2-especificacoes")).toContain("~90 graus");        // primeiro a usar a foto 2
    expect(prompt(parcial, "3-avaliacoes")).toContain("ANGULO SEM REFERENCIA"); // repete a foto 2
  });
});

describe("layout do diretor vence as prescricoes fixas", () => {
  const comLayout = { ...brief, img3_avaliacoes: { headline: "H", layout: "Produto a ESQUERDA, cards flutuando a direita" } };

  it("usa o layout do diretor e remove as instrucoes de posicao contrarias", () => {
    const p = prompt(comLayout, "3-avaliacoes");
    expect(p).toContain("Produto a ESQUERDA, cards flutuando a direita");
    expect(p).not.toContain("Lateral esquerda: 4 cards de avaliacao EMPILHADOS");
    expect(p).not.toContain("Produto fotografado limpo a DIREITA");
    expect(p).not.toContain("ESPECIFICACAO EXATA DESTA IMAGEM"); // bloco de modelo JSON
  });

  it("mantem as REGRAS de copy mesmo com layout do diretor", () => {
    const p = prompt(comLayout, "3-avaliacoes");
    expect(p).toContain("5 estrelas douradas CHEIAS");
    expect(p).toContain("NUNCA rosto");
    expect(p).toContain("nunca complete com promessa de envio");
  });

  it("sem layout do diretor, o molde fixo continua valendo (compat)", () => {
    const p = prompt({ ...brief, img3_avaliacoes: { headline: "H" } }, "3-avaliacoes");
    expect(p).toContain("cards de avaliacao empilhados a esquerda");
    expect(p).toContain("Produto fotografado limpo a DIREITA");
  });
});

describe("faixa de rodape: filtro de rotulo inventado", () => {
  const comRodape = (rotulos) => ({ ...brief, img3_avaliacoes: { headline: "H", layout: "L", beneficios_rodape: rotulos } });

  it("remove promessa de logistica/garantia/procedencia (caso real)", () => {
    const p = prompt(comRodape(["Envio Imediato", "Produto Original", "Garantia de Qualidade", "Kit Completo"]), "3-avaliacoes");
    for (const r of ["Envio Imediato", "Produto Original", "Garantia de Qualidade", "Kit Completo"]) expect(p).not.toContain(r);
    expect(p).toContain("SEM faixa inferior de beneficios");
  });

  it("mantem rotulo de spec real e avisa pra nao completar", () => {
    const p = prompt(comRodape(["Bateria 7 Dias", "Envio Imediato", "2ATM"]), "3-avaliacoes");
    expect(p).toContain("Bateria 7 Dias");
    expect(p).toContain("2ATM");
    expect(p).not.toContain("Envio Imediato");
    expect(p).toContain("use SO estes 2");
  });
});

describe("POSE_APOIADA", () => {
  it("entra no objetivo do slot, ANTES do bloco FIDELITY", () => {
    const p = prompt({ ...brief, img2_specs: { layout: "Produto em angulo lateral (foto 2)" } }, "2-especificacoes");
    expect(p).toContain(POSE_APOIADA);
    // Posicao e o ponto, nao o texto: perto da linha de layout do brief (que venceu no
    // caso real do 10534) e antes do FIDELITY generico, que ficava longe demais.
    expect(p.indexOf(POSE_APOIADA)).toBeLessThan(p.indexOf("Fidelidade obrigatoria ao produto"));
    expect(p.indexOf("Produto em angulo lateral (foto 2)")).toBeLessThan(p.indexOf(POSE_APOIADA));
  });
});
