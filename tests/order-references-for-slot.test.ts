import { describe, expect, it } from "vitest";
import { orderReferencesForSlot } from "@/lib/candidate-media";

const URLS = ["https://x/frente.jpg", "https://x/lateral.jpg", "https://x/verso.jpg"];

describe("orderReferencesForSlot", () => {
  it("poe na frente a foto que o diretor escolheu pro slot", () => {
    const ad = { referencia_por_imagem: { "1": 1, "2": 2, "3": 3, "4": 1 } };
    expect(orderReferencesForSlot(URLS, ad, "2-especificacoes")[0]).toBe("https://x/lateral.jpg");
    expect(orderReferencesForSlot(URLS, ad, "3-avaliacoes")[0]).toBe("https://x/verso.jpg");
  });

  it("mantem as demais como fallback, sem descartar nem duplicar", () => {
    const ad = { referencia_por_imagem: { "3": 3 } };
    const out = orderReferencesForSlot(URLS, ad, "3-avaliacoes");
    expect(out).toEqual(["https://x/verso.jpg", "https://x/frente.jpg", "https://x/lateral.jpg"]);
  });

  it("cai na ordem original quando o brief nao decidiu ou o indice e invalido", () => {
    expect(orderReferencesForSlot(URLS, null, "2-especificacoes")).toEqual(URLS);
    expect(orderReferencesForSlot(URLS, {}, "2-especificacoes")).toEqual(URLS);
    expect(orderReferencesForSlot(URLS, { referencia_por_imagem: { "2": 9 } }, "2-especificacoes")).toEqual(URLS);
    expect(orderReferencesForSlot(URLS, { referencia_por_imagem: { "2": "lateral" } }, "2-especificacoes")).toEqual(URLS);
  });

  it("nao mexe quando so existe uma foto (caso mais comum hoje)", () => {
    const one = ["https://x/unica.jpg"];
    expect(orderReferencesForSlot(one, { referencia_por_imagem: { "2": 1 } }, "2-especificacoes")).toEqual(one);
  });
});
