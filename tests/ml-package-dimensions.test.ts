import { describe, expect, it } from "vitest";
import { readMlPackageDimensions } from "@/lib/ml-package-dimensions";

describe("readMlPackageDimensions", () => {
  it("normaliza embalagem em centimetros e gramas inteiros", () => {
    expect(readMlPackageDimensions({
      "Altura do Produto Embalado(cm)": "10,5",
      "Largura do Produto Embalado(cm)": "20",
      "Profundidade do produto Embalado(cm)": "30",
      PesoBruto: "0,761"
    })).toEqual({ heightCm: 10.5, widthCm: 20, lengthCm: 30, weightG: 761 });
  });

  it("nao cota com dimensoes incompletas", () => {
    expect(readMlPackageDimensions({ Altura: 10, Largura: 20, PesoBruto: 1 })).toBeNull();
  });
});
