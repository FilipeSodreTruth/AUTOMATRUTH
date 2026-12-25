import { describe, expect, it } from "vitest";
import { readMlPackageDimensions } from "@/lib/ml-package-dimensions";

describe("readMlPackageDimensions", () => {
  const medidas = { Altura: 10, Largura: 20, Comprimento: 30 };

  it.each([
    { campo: "PesoBruto", valor: "0.325", gramas: 325 },
    { campo: "PesoLiquido", valor: "1.325", gramas: 1325 },
    { campo: "PesoBruto", valor: "0.325 kg", gramas: 325 },
    { campo: "Peso bruto (Kg)", valor: "0,325", gramas: 325 },
    { campo: "Peso", valor: 0.325, gramas: 325 }
  ])("converte $campo de $valor kg para $gramas g sem peso explícito em gramas", ({ campo, valor, gramas }) => {
    expect(readMlPackageDimensions({ ...medidas, [campo]: valor })?.weightG).toBe(gramas);
  });

  it("prioriza o peso em gramas e preserva o ponto de milhar nesse campo", () => {
    expect(readMlPackageDimensions({ ...medidas, "Peso (g)": "1.250", PesoBruto: "0.325" })?.weightG).toBe(1250);
  });

  it("normaliza embalagem em centimetros e gramas inteiros, arredondando pra cima", () => {
    expect(readMlPackageDimensions({
      "Altura do Produto Embalado(cm)": "10,5",
      "Largura do Produto Embalado(cm)": "20",
      "Profundidade do produto Embalado(cm)": "30",
      PesoBruto: "0,761"
    })).toEqual({ heightCm: 11, widthCm: 20, lengthCm: 30, weightG: 761 });
  });

  it("nao cota com dimensoes incompletas", () => {
    expect(readMlPackageDimensions({ Altura: 10, Largura: 20, PesoBruto: 1 })).toBeNull();
  });

  it("arredonda largura fracionaria pra cima - regressao do 400 em shipping_options/free", () => {
    // Caso real: Chaleira Eletrica Triunfo (Mega10) tinha Largura=19,5cm,
    // gerando a string de dimensoes "24x19.5x19,800" - o ML rejeita com
    // "Invalid format to dimensions field" porque exige centimetros
    // inteiros. Math.ceil evita subestimar a embalagem.
    expect(readMlPackageDimensions({
      Altura: "24",
      Largura: "19,5",
      Profundidade: "19",
      PesoBruto: "0,8"
    })).toEqual({ heightCm: 24, widthCm: 20, lengthCm: 19, weightG: 800 });
  });
});
