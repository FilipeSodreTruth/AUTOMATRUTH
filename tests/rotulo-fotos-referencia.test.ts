import { describe, expect, it } from "vitest";
import { eligibleReferenceUrls, orderReferencesForSlot } from "@/lib/candidate-media";
import { deriveSemAngulo } from "@/lib/image-art-direction";

const URLS = ["https://x/frente.jpg", "https://x/card.jpg", "https://x/lateral.jpg"];
const FOTOS = [
  { n: 1, angulo: "frontal", tipo: "produto" },
  { n: 2, angulo: "indefinido", tipo: "card" },
  { n: 3, angulo: "lateral", tipo: "produto" },
];

describe("eligibleReferenceUrls", () => {
  it("barra card/embalagem como referencia de geracao", () => {
    expect(eligibleReferenceUrls(URLS, { fotos: FOTOS })).toEqual(["https://x/frente.jpg", "https://x/lateral.jpg"]);
  });

  it("devolve tudo quando nao ha rotulo (brief antigo em cache)", () => {
    expect(eligibleReferenceUrls(URLS, null)).toEqual(URLS);
    expect(eligibleReferenceUrls(URLS, {})).toEqual(URLS);
  });

  it("nunca devolve lista vazia - anuncio so de card cai na lista inteira", () => {
    const soCard = [{ n: 1, tipo: "card" }, { n: 2, tipo: "card" }, { n: 3, tipo: "card" }];
    expect(eligibleReferenceUrls(URLS, { fotos: soCard })).toEqual(URLS);
  });
});

describe("orderReferencesForSlot com rotulo", () => {
  it("ignora o mapa quando o diretor apontou pra uma foto barrada", () => {
    const ad = { fotos: FOTOS, referencia_por_imagem: { "2": 2 } };
    expect(orderReferencesForSlot(URLS, ad, "2-especificacoes")[0]).toBe("https://x/frente.jpg");
  });

  it("continua honrando o mapa quando a foto escolhida e de produto", () => {
    const ad = { fotos: FOTOS, referencia_por_imagem: { "2": 3 } };
    expect(orderReferencesForSlot(URLS, ad, "2-especificacoes")).toEqual(["https://x/lateral.jpg", "https://x/frente.jpg"]);
  });
});

describe("deriveSemAngulo", () => {
  it("marca o slot cujo angulo nenhuma foto de PRODUTO cobre", () => {
    // frontal + lateral: falta verso (slot 3) e topo (slot 4).
    expect(deriveSemAngulo({ fotos: FOTOS, imagens_sem_angulo_real: [] })).toEqual([3, 4]);
  });

  it("nao conta card como cobertura de angulo", () => {
    const fotos = [{ n: 1, angulo: "frontal", tipo: "produto" }, { n: 2, angulo: "verso", tipo: "card" }];
    expect(deriveSemAngulo({ fotos, imagens_sem_angulo_real: [] })).toContain(3);
  });

  it("e uniao com o que o modelo declarou, nunca substituicao", () => {
    const fotos = [
      { n: 1, angulo: "frontal", tipo: "produto" },
      { n: 2, angulo: "lateral", tipo: "produto" },
      { n: 3, angulo: "verso", tipo: "produto" },
      { n: 4, angulo: "topo", tipo: "produto" },
    ];
    expect(deriveSemAngulo({ fotos, imagens_sem_angulo_real: [2] })).toEqual([2]);
  });

  it("sem o campo fotos devolve o que o modelo mandou (brief antigo)", () => {
    expect(deriveSemAngulo({ imagens_sem_angulo_real: [3, 4] })).toEqual([3, 4]);
    expect(deriveSemAngulo({})).toEqual([]);
  });
});

