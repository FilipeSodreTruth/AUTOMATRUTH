import { parseBrazilianNumber } from "@/lib/utils";

export type MlPackageDimensions = {
  heightCm: number;
  widthCm: number;
  lengthCm: number;
  weightG: number;
};

export function readMlPackageDimensions(
  raw: Record<string, unknown>,
  defaults: Partial<MlPackageDimensions> = {}
): MlPackageDimensions | null {
  const read = (keys: string[]) => {
    for (const key of keys) {
      const value = parseBrazilianNumber(raw[key] as never);
      if (value !== null && value > 0) return value;
    }
    return null;
  };
  const heightCm = read(["Altura do Produto Embalado(cm)", "Altura (cm)", "Altura"]) ?? defaults.heightCm ?? null;
  const widthCm = read(["Largura do Produto Embalado(cm)", "Largura (cm)", "Largura"]) ?? defaults.widthCm ?? null;
  const lengthCm = read(["Profundidade do produto Embalado(cm)", "Comprimento (cm)", "Profundidade (cm)", "Comprimento", "Profundidade"]) ?? defaults.lengthCm ?? null;
  const explicitWeightG = read(["Peso (g)", "Peso g", "Peso padrao g", "Peso padrão (g)"]);
  const weightKg = read(["PesoBruto", "PesoLiquido", "Peso", "Peso bruto (Kg)"]);
  const weightG = explicitWeightG ?? (weightKg ? Math.round(weightKg * 1000) : defaults.weightG ?? null);
  return heightCm && widthCm && lengthCm && weightG
    ? { heightCm, widthCm, lengthCm, weightG: Math.round(weightG) }
    : null;
}
