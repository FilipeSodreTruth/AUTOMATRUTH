import { parseBrazilianNumber } from "@/lib/utils";

export type MlPackageDimensions = {
  heightCm: number;
  widthCm: number;
  lengthCm: number;
  weightG: number;
};

function parsePackageKg(value: unknown) {
  // O enriquecimento grava kg com ponto decimal (0.325). Em gramas e
  // outros campos, o mesmo ponto pode separar milhares (1.250 g).
  const decimal = typeof value === "string" && value.trim().match(/^(\d+\.\d+)\s*(?:kg)?$/i);
  return parseBrazilianNumber(decimal ? Number(decimal[1]) : value);
}

export function readMlPackageDimensions(
  raw: Record<string, unknown>,
  defaults: Partial<MlPackageDimensions> = {}
): MlPackageDimensions | null {
  const read = (keys: string[], parse = parseBrazilianNumber) => {
    for (const key of keys) {
      const value = parse(raw[key]);
      if (value !== null && value > 0) return value;
    }
    return null;
  };
  const heightCm = read(["Altura do Produto Embalado(cm)", "Altura (cm)", "Altura"]) ?? defaults.heightCm ?? null;
  const widthCm = read(["Largura do Produto Embalado(cm)", "Largura (cm)", "Largura"]) ?? defaults.widthCm ?? null;
  const lengthCm = read(["Profundidade do produto Embalado(cm)", "Comprimento (cm)", "Profundidade (cm)", "Comprimento", "Profundidade"]) ?? defaults.lengthCm ?? null;
  const explicitWeightG = read(["Peso (g)", "Peso g", "Peso padrao g", "Peso padrão (g)"]);
  const weightKg = read(["PesoBruto", "PesoLiquido", "Peso", "Peso bruto (Kg)"], parsePackageKg);
  const weightG = explicitWeightG ?? (weightKg ? Math.round(weightKg * 1000) : defaults.weightG ?? null);
  // A API de frete do ML exige centimetros inteiros no formato
  // "AlturaxLarguraxComprimento,Peso" - arredonda pra cima (nunca
  // subestima a embalagem) pra nao inflar a margem com frete mais barato
  // do que o real.
  return heightCm && widthCm && lengthCm && weightG
    ? {
      heightCm: Math.ceil(heightCm),
      widthCm: Math.ceil(widthCm),
      lengthCm: Math.ceil(lengthCm),
      weightG: Math.round(weightG)
    }
    : null;
}
